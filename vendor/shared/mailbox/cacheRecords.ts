import type { LocatedMailMessage } from './client';

export interface MailRecords { list: string | null; index: string | null }
export interface MailRecordChange {
  list?: string;
  index: string;
  bodies: [key: string, value: string][];
  removed?: string[];
  clearedPrefixes?: string[];
}
export type MailRecordMode = 'read' | 'list' | 'preview';
export type MailRecordEdit = (current: MailRecords) => MailRecordChange | undefined;

export interface MailboxCacheStorage {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  update?(change: (current: string | null) => string): Promise<void>;
  readDetail?(key: string): Promise<string | null>;
  writeDetail?(key: string, value: string): Promise<void>;
  clearDetails?(prefix: string): Promise<void>;
  /** Commit the index and bodies atomically. Only upgrades and concurrent folder changes require a list read. */
  records?(mode: MailRecordMode, change: MailRecordEdit): Promise<void>;
}

export interface FolderVersion { prefix: string; validity: string; requested: number }
export const folderPrefix = (accountId: string, folderId: string) =>
  JSON.stringify([accountId, folderId]).slice(0, -1) + ',';
interface DetailIndex {
  accounts: { id: string }[];
  versions: FolderVersion[];
  bindings: Record<string, number>;
  details: string[];
  folderChecks?: Record<string, number>;
  views?: { requested?: number; messages: { key: string }[] }[];
}
interface Codec<T> { encode: (snapshot: T) => string; decode: (raw: string | null) => T }
interface Detail { message: LocatedMailMessage; binding: number; checked?: number }
interface PreviewBatch { entries: Map<string, Detail>; flush: () => void }
export type MailCacheEdit<T> = (snapshot: T) => string[] | void;

const writes = new WeakMap<MailboxCacheStorage, Promise<void>>();
const batches = new WeakMap<MailboxCacheStorage, PreviewBatch>();
const PREVIEW_BATCH_MS = 120;
const MAX_BATCH_SIZE = 8;

function enqueue(storage: MailboxCacheStorage, work: () => Promise<void>) {
  // A failed disk write must not poison the queue for subsequent messages.
  writes.set(storage, (writes.get(storage) ?? Promise.resolve()).then(work).catch(() => undefined));
}

export function outdated(key: string, version: FolderVersion) {
  return key.startsWith(version.prefix) && !key.startsWith(version.prefix + '"' + version.validity + '.');
}

function newerCheck(data: DetailIndex, { message, checked }: Detail) {
  if (checked === undefined) return;
  const updated = data.folderChecks?.[folderPrefix(message.accountId, message.folderId)];
  return updated !== undefined && updated > checked ? updated : undefined;
}

export function canSaveDetail(data: DetailIndex, entry: Detail) {
  const { message, binding } = entry;
  if (!data.accounts.some(item => item.id === message.accountId) ||
      binding !== (data.bindings[message.accountId] ?? 0) ||
      data.versions.some(version => outdated(message.key, version))) return false;
  const checked = newerCheck(data, entry);
  return checked === undefined || !!data.views?.some(view =>
    (view.requested ?? 0) >= checked && view.messages.some(row => row.key === message.key));
}

// Only the keys added since the last list mutation live in this small, independently encrypted index.
// The next list write merges them back into the existing v1 snapshot, keeping old offline caches readable.
function indexFor({ accounts, versions, bindings, folderChecks }: DetailIndex): DetailIndex {
  return { accounts: accounts.map(({ id }) => ({ id })), versions, bindings, folderChecks, details: [] };
}

function readIndex(raw: string | null): DetailIndex | undefined {
  if (!raw) return;
  try {
    const index = JSON.parse(raw) as DetailIndex;
    if (Array.isArray(index?.accounts) && Array.isArray(index.versions) && index.bindings &&
        Array.isArray(index.details) && index.details.every(key => typeof key === 'string')) return index;
  } catch { /* A future list write rebuilds an unreadable auxiliary index. */ }
}

function addKeys(data: DetailIndex, keys: string[]) {
  if (keys.length) data.details = [...new Set([...data.details, ...keys])];
}

function bodyRecord({ binding, message }: Detail): [string, string] {
  return [message.key, JSON.stringify({ binding, message })];
}

function removedKeys(before: string[], after: string[], prefixes: string[]) {
  if (before === after) return [];
  const retained = new Set(after);
  return before.filter(key => !retained.has(key) && !prefixes.some(prefix => key.startsWith(prefix)));
}

export class MailCacheRecords<T extends DetailIndex> {
  constructor(private storage: MailboxCacheStorage | undefined, private codec: Codec<T>) {}

  private snapshot({ list, index }: MailRecords) {
    const data = this.codec.decode(list);
    addKeys(data, readIndex(index)?.details ?? []);
    return data;
  }

  async restore() {
    const storage = this.storage;
    if (!storage) return this.codec.decode(null);
    batches.get(storage)?.flush();
    await writes.get(storage);
    if (!storage.records) return this.codec.decode(await storage.read());
    let result: T | undefined;
    await storage.records('read', current => {
      result = this.snapshot(current);
      return undefined;
    });
    return result ?? this.codec.decode(null);
  }

  change(edit: MailCacheEdit<T>, opened?: Detail) {
    const storage = this.storage;
    if (!storage) return;
    const batch = batches.get(storage);
    if (opened) batch?.entries.delete(opened.message.key);
    batch?.flush();
    enqueue(storage, () => {
      if (!storage.records) return this.legacy(storage, opened ? [opened] : [], edit);
      return storage.records('list', current => {
        const data = this.snapshot(current);
        const before = data.details;
        const clearedPrefixes = edit(data) ?? [];
        const list = this.codec.encode(data);
        const removed = removedKeys(before, data.details, clearedPrefixes);
        const bodies = opened && canSaveDetail(data, opened) ? [bodyRecord(opened)] : [];
        return { list, index: JSON.stringify(indexFor(data)), bodies, removed, clearedPrefixes };
      });
    });
  }

  preview(entry: Detail) {
    const storage = this.storage;
    if (!storage) return;
    const batch = batches.get(storage) ?? this.beginBatch(storage);
    batch.entries.set(entry.message.key, entry);
    if (batch.entries.size >= MAX_BATCH_SIZE) batch.flush();
  }

  private beginBatch(storage: MailboxCacheStorage) {
    const entries = new Map<string, Detail>();
    const flush = () => {
      clearTimeout(timer);
      batches.delete(storage);
      if (entries.size) enqueue(storage, () => this.storePreviews(storage, [...entries.values()]));
    };
    const timer = setTimeout(flush, PREVIEW_BATCH_MS);
    const batch = { entries, flush };
    batches.set(storage, batch);
    return batch;
  }

  private async storePreviews(storage: MailboxCacheStorage, entries: Detail[]) {
    if (!storage.records) return this.legacy(storage, entries);
    const write = (index: DetailIndex, authority = index) => {
      const bodies = entries.filter(entry => canSaveDetail(authority, entry)).map(bodyRecord);
      if (!bodies.length) return;
      addKeys(index, bodies.map(([key]) => key));
      return { index: JSON.stringify(index), bodies };
    };
    let checkList = false;
    await storage.records('preview', current => {
      const index = readIndex(current.index) ?? indexFor(this.codec.decode(current.list));
      checkList = entries.some(entry => newerCheck(index, entry) !== undefined);
      return checkList ? undefined : write(index);
    });
    // A different window finished a complete folder read while these previews were pending.
    // Look up membership only on that race. Returning no list keeps the body writes insert-only.
    if (checkList) await storage.records('list', current => {
      const data = this.snapshot(current);
      return write(readIndex(current.index) ?? indexFor(data), data);
    });
  }

  // Storage without an atomic index still checks both sides of the batch for concurrent unlink/rebind.
  private async legacy(storage: MailboxCacheStorage, entries: Detail[], edit?: MailCacheEdit<T>) {
    if (entries.length && storage.writeDetail) {
      const before = this.codec.decode(await storage.read());
      entries = entries.filter(entry => canSaveDetail(before, entry));
      for (const entry of entries) await storage.writeDetail(...bodyRecord(entry));
    }
    const stale = new Set<string>();
    const merge = (raw: string | null) => {
      const data = this.codec.decode(raw);
      const before = data.details;
      stale.clear();
      for (const entry of entries) if (!canSaveDetail(data, entry)) stale.add(entry.message.key);
      const prefixes = edit?.(data) ?? [];
      if (!edit) addKeys(data, entries.map(entry => entry.message.key).filter(key => !stale.has(key)));
      const list = this.codec.encode(data);
      for (const prefix of prefixes) stale.add(prefix);
      for (const key of removedKeys(before, data.details, prefixes)) stale.add(key);
      return list;
    };
    if (storage.update) await storage.update(merge);
    else await storage.write(merge(await storage.read()));
    for (const key of stale) await storage.clearDetails?.(key);
  }
}
