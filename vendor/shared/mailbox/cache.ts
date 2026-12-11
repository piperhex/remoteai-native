import type { LocatedMailMessage, LocatedMailSummary, MailAccount, MailFeatures, MailFolder, MailProvider } from './client';
import type { MailProviderMethods } from './providers';

export interface MailboxCacheStorage {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  update?(change: (current: string | null) => string): Promise<void>;
  readDetail?(key: string): Promise<string | null>;
  writeDetail?(key: string, value: string): Promise<void>;
  clearDetails?(prefix: string): Promise<void>;
}
interface Scope { allInboxes: boolean; accountId: string; folderId: string; query: string }
export interface MailCatalog { features: MailFeatures; providers: MailProvider[]; providerMethods: MailProviderMethods }
export interface MailPageAnchor { ids: string[]; end: string }
interface View extends Scope {
  messages: LocatedMailSummary[]; total: number | null; requested?: number; head?: MailPageAnchor; next?: string;
  history?: { depth: number; tail?: LocatedMailSummary };
}
export const cacheRequestTime = () => typeof performance !== 'undefined' && Number.isFinite(performance.timeOrigin)
  ? performance.timeOrigin + performance.now() : Date.now();
interface FolderVersion { prefix: string; validity: string; requested: number }
interface AccountFolders { accountId: string; folders: MailFolder[] }
interface Snapshot {
  version: 1; accounts: MailAccount[]; folders: AccountFolders[]; catalog: MailCatalog | null;
  directoryFetchedAt?: number; directoryVersion?: number;
  sources?: Record<string, string>;
  selection?: Scope & { at: number };
  views: View[]; details: string[]; accountRevision: number;
  recentReads: { key: string; at: number }[];
  bindings: Record<string, number>; versions: FolderVersion[];
}
export const MAX_CACHED_MAIL_ROWS = 5000;
const MAX_VIEWS = 24, MAX_MEMORY_DETAILS = 64, MAX_CHARS = 4_000_000;
const DIRECTORY_TTL_MS = 5 * 24 * 60 * 60 * 1000;
// Refresh older provider catalogs once to discover newly available mailbox actions.
const DIRECTORY_VERSION = 2;
const writes = new WeakMap<MailboxCacheStorage, Promise<void>>();
const empty = (): Snapshot => ({
  version: 1, accounts: [], folders: [], views: [], details: [], catalog: null, accountRevision: 0, recentReads: [],
  bindings: {}, versions: [],
});
function decode(value: string | null): Snapshot {
  if (!value || value.length > MAX_CHARS) return empty();
  try {
    const data = JSON.parse(value) as Snapshot;
    if (data?.version === 1 && Array.isArray(data.accounts) && Array.isArray(data.folders) &&
        Array.isArray(data.views) && Array.isArray(data.details) && data.views.every(view =>
          typeof view.folderId === 'string' && typeof view.query === 'string' && Array.isArray(view.messages)) &&
        data.folders.every(item => Array.isArray(item.folders)) && data.details.every(key => typeof key === 'string')
        && Array.isArray(data.recentReads) && !!data.bindings && Array.isArray(data.versions)) return data;
  } catch { /* Missing or obsolete device data can be recovered from the provider. */ }
  return empty();
}
function encode(data: Snapshot) {
  let value = JSON.stringify(data);
  while (value.length > MAX_CHARS) {
    if (data.views.length > 1) data.views.pop();
    else if (data.views[0]?.messages.length) {
      const view = data.views[0];
      view.messages.length = Math.floor(view.messages.length / 2);
      delete view.next;
    }
    else if (data.details.length) data.details.length = Math.floor(data.details.length / 2);
    else return JSON.stringify(empty());
    value = JSON.stringify(data);
  }
  return value;
}
const sameScope = (a: Scope, b: Scope) => a.accountId === b.accountId && a.allInboxes === b.allInboxes
  && a.query === b.query && a.folderId === b.folderId;
const sameAccounts = (a: MailAccount[], b: MailAccount[]) =>
  a.length === b.length && a.every(item => b.some(account => account.id === item.id));
function keepAccounts(data: Snapshot, accounts: MailAccount[], revision: number) {
  if (revision < data.accountRevision) return;
  const ids = new Set(accounts.map(item => item.id));
  const changed = !sameAccounts(accounts, data.accounts);
  data.accounts = accounts;
  data.accountRevision = revision;
  const selected = data.selection;
  if (selected && (selected.allInboxes ? accounts.length < 2 : !ids.has(selected.accountId))) delete data.selection;
  data.folders = data.folders.filter(item => ids.has(item.accountId));
  data.views = data.views.filter(view => view.allInboxes ? !changed : ids.has(view.accountId));
  if (changed && data.sources) {
    data.sources = Object.fromEntries(Object.entries(data.sources).filter(([id]) => ids.has(id)));
  }
  if (changed) data.details = data.details.filter(key => accounts.some(account => key.startsWith(accountPrefix(account.id))));
  if (changed) data.recentReads = data.recentReads.filter(item => data.details.includes(item.key));
}
const accountPrefix = (id: string) => JSON.stringify([id]).slice(0, -1) + ',';
const folderPrefix = (accountId: string, folderId: string) => JSON.stringify([accountId, folderId]).slice(0, -1) + ',';
function folderVersions(messages: LocatedMailSummary[], requested: number) {
  const versions = new Map<string, FolderVersion>();
  for (const row of messages) {
    const validity = /^(\d+)\.\d+$/.exec(row.id)?.[1];
    const prefix = folderPrefix(row.accountId, row.folderId);
    if (validity && !versions.has(prefix)) versions.set(prefix, { prefix, validity, requested });
  }
  return [...versions.values()];
}
function outdated(key: string, version: FolderVersion) {
  return key.startsWith(version.prefix) && !key.startsWith(version.prefix + '"' + version.validity + '.');
}
function retainHistory(view: View, previous?: View): View {
  if (!previous) return view;
  const history = previous.history ?? { depth: previous.messages.length, tail: previous.messages.at(-1) };
  // Only join the lists at a confirmed common row. A gap requires online pagination to reconnect them.
  const last = view.messages.at(-1);
  const anchor = last ? previous.messages.findIndex(row => row.key === last.key && row.source === last.source) : -1;
  const versions = folderVersions(view.messages, 0);
  const fresh = new Set(view.messages.map(row => row.key));
  const older = anchor < 0 ? [] : previous.messages.slice(anchor + 1)
    .filter(row => !fresh.has(row.key) && !versions.some(version => outdated(row.key, version)));
  return { ...view, history, messages: [...view.messages, ...older], next: undefined };
}
function applyReadReceipts(data: Snapshot, rows: LocatedMailSummary[], requested: number) {
  const confirmed = new Set(data.recentReads.filter(item => item.at >= requested).map(item => item.key));
  return confirmed.size ? rows.map(row => row.unread && confirmed.has(row.key) ? { ...row, unread: false } : row) : rows;
}

export class MailboxCache {
  private data = empty();
  private bodies = new Map<string, LocatedMailMessage>();
  private ready = false;
  constructor(private storage?: MailboxCacheStorage) {}
  async restore() {
    if (!this.ready && this.storage) {
      try {
        await writes.get(this.storage);
        this.data = decode(await this.storage.read());
      } catch { /* Unavailable device storage must not prevent an online session. */ }
    }
    this.ready = true;
    return this.data;
  }
  private change(edit: (snapshot: Snapshot) => void) {
    edit(this.data);
    const storage = this.storage;
    if (!storage) return;
    const merge = (current: string | null) => {
      const data = decode(current);
      edit(data);
      return encode(data);
    };
    const save = storage.update ? () => storage.update!(merge) : async () => {
      await storage.write(merge(await storage.read()));
    };
    writes.set(storage, (writes.get(storage) ?? Promise.resolve()).then(save).catch(() => undefined));
  }
  private queueDetail(work: (storage: MailboxCacheStorage) => Promise<void>) {
    const storage = this.storage;
    if (storage) writes.set(storage, (writes.get(storage) ?? Promise.resolve()).then(() => work(storage))
      .catch(() => undefined));
  }
  view(scope: Scope) { return this.data.views.find(item => sameScope(item, scope)); }
  retainedTail(scope: Scope, head: MailPageAnchor, total?: number) {
    const cached = this.view(scope);
    if (!head.end || !cached?.head || cached.history || cached.next === undefined ||
        total === undefined || cached.total !== total) return;
    const previous = cached.head;
    if (cached.messages.length <= head.ids.length || previous.ids.length !== head.ids.length ||
        previous.end !== head.end || !head.ids.every((id, index) => id === previous.ids[index])) return;
    return { messages: cached.messages.slice(head.ids.length), next: cached.next, total };
  }
  markInboxRead(accountId: string, source: string, cursor: string) {
    const [validity, firstNew] = cursor.split('.');
    this.change(data => {
      if (data.sources?.[accountId] !== source) return;
      for (const view of data.views) {
        view.messages = view.messages.map(row => {
          if (!row.unread || row.accountId !== accountId || row.folderId.toUpperCase() !== 'INBOX') return row;
          const [generation, uid] = row.id.split('.');
          return generation === validity && Number(uid) < Number(firstNew) ? { ...row, unread: false } : row;
        });
      }
    });
  }
  rememberSelection(scope: Scope) {
    const { accountId, allInboxes, folderId, query } = scope;
    const selection = { accountId, allInboxes, folderId, query, at: cacheRequestTime() };
    this.change(data => {
      if (allInboxes ? data.accounts.length < 2 : !data.accounts.some(item => item.id === accountId)) return;
      if (!data.selection || selection.at >= data.selection.at) data.selection = selection;
    });
  }
  folders(id: string) { return this.data.folders.find(item => item.accountId === id)?.folders ?? []; }
  hasDetail(key: string) { return this.bodies.has(key) || this.data.details.includes(key); }
  canReadDetails() { return !!this.storage?.readDetail; }
  reconcile(rows: LocatedMailSummary[], requested: number) { return applyReadReceipts(this.data, rows, requested); }
  async detail(key: string): Promise<LocatedMailMessage | undefined> {
    const cached = this.bodies.get(key);
    if (cached) return cached;
    if (!this.storage?.readDetail) return;
    try {
      const value = await this.storage.readDetail(key);
      if (!value) return;
      const { binding, message } = JSON.parse(value) as { binding: number; message: LocatedMailMessage };
      if (message.key !== key || typeof message.body !== 'string' ||
          binding !== (this.data.bindings[message.accountId] ?? 0) ||
          !this.data.accounts.some(account => account.id === message.accountId)) return;
      this.remember(message);
      return message;
    } catch { /* A missing device copy can be recovered by fetching this message. */ }
  }
  directory() {
    const age = Date.now() - (this.data.directoryFetchedAt ?? 0);
    if (this.data.directoryVersion === DIRECTORY_VERSION && this.data.directoryFetchedAt &&
        this.data.catalog && age >= 0 && age < DIRECTORY_TTL_MS)
      return { ...this.data.catalog, accounts: this.data.accounts };
  }
  saveDirectory(catalog: MailCatalog, accounts: MailAccount[], requested: number) {
    const removed = this.data.accounts.filter(item => !accounts.some(account => account.id === item.id));
    this.change(data => {
      if (requested < data.accountRevision) return;
      keepAccounts(data, accounts, requested);
      data.catalog = catalog;
      data.directoryVersion = DIRECTORY_VERSION;
      data.directoryFetchedAt = requested;
    });
    removed.forEach(account => this.clearPrefix(accountPrefix(account.id)));
  }
  accounts(accounts: MailAccount[], revision: number) {
    const removed = this.data.accounts.filter(item => !accounts.some(account => item.id === account.id));
    this.change(data => keepAccounts(data, accounts, revision));
    removed.forEach(account => this.clearPrefix(accountPrefix(account.id)));
  }
  remove(id: string, revision: number) {
    this.change(data => keepAccounts(data, data.accounts.filter(account => account.id !== id), revision));
    this.clearPrefix(accountPrefix(id));
  }
  rebind(id: string) {
    const prefix = accountPrefix(id);
    const binding = Date.now();
    this.change(data => {
      if (binding < (data.bindings[id] ?? 0)) return;
      data.bindings[id] = binding;
      data.views = data.views.filter(view => !view.allInboxes && view.accountId !== id);
      data.folders = data.folders.filter(item => item.accountId !== id);
      data.details = data.details.filter(key => !key.startsWith(prefix));
      data.versions = data.versions.filter(version => !version.prefix.startsWith(prefix));
      data.recentReads = data.recentReads.filter(item => !item.key.startsWith(prefix));
    });
    this.clearPrefix(prefix);
  }
  observeSource(id: string, source?: string) {
    if (!source || !/^[0-9a-f]{32}$/.test(source)) return false;
    const previous = this.data.sources?.[id];
    if (source === previous) return false;
    if (previous) this.rebind(id);
    this.change(data => {
      if (data.accounts.some(item => item.id === id)) data.sources = { ...data.sources, [id]: source };
    });
    return !!previous;
  }
  private clearPrefix(prefix: string) {
    for (const key of this.bodies.keys()) if (key.startsWith(prefix)) this.bodies.delete(key);
    this.queueDetail(async storage => { await storage.clearDetails?.(prefix); });
  }
  saveFolders(accountId: string, folders: MailFolder[]) {
    for (const old of this.folders(accountId)) {
      if (!folders.some(folder => folder.id === old.id))
        this.clearPrefix(JSON.stringify([accountId, old.id]).slice(0, -1) + ',');
    }
    this.change(data => {
      if (!data.accounts.some(item => item.id === accountId)) return;
      data.folders = [{ accountId, folders }, ...data.folders.filter(item => item.accountId !== accountId)];
      const ids = new Set(folders.map(folder => folder.id));
      data.views = data.views.filter(item => item.accountId !== accountId || ids.has(item.folderId));
      data.details = data.details.filter(key => !key.startsWith(accountPrefix(accountId)) ||
        folders.some(item => key.startsWith(JSON.stringify([accountId, item.id]).slice(0, -1) + ',')));
    });
  }
  saveView(state: View, accounts: MailAccount[], requested: number, deferHistory = false) {
    if (deferHistory) state = retainHistory(state, this.view(state));
    const { accountId, allInboxes, folderId, query, total } = state;
    const messages = state.messages.slice(0, MAX_CACHED_MAIL_ROWS);
    const complete = !deferHistory && !allInboxes && !query && messages.length === total;
    const prefix = folderPrefix(accountId, folderId);
    const versions = folderVersions(messages, requested);
    const bindings = { ...this.data.bindings };
    const keys = new Set(messages.map(row => row.key));
    const absent = (key: string) => (complete && key.startsWith(prefix) && !keys.has(key)) ||
      versions.some(version => outdated(key, version));
    const removed = this.data.details.filter(absent);
    this.change(data => {
      if (allInboxes ? !sameAccounts(accounts, data.accounts) : !data.accounts.some(a => a.id === accountId)) return;
      if (accounts.some(account => (allInboxes || account.id === accountId) &&
        (bindings[account.id] ?? 0) !== (data.bindings[account.id] ?? 0))) return;
      if ((data.views.find(item => sameScope(item, state))?.requested ?? 0) > requested) return;
      if (versions.some(version => data.versions.some(old => old.prefix === version.prefix &&
        old.requested > requested && old.validity !== version.validity))) return;
      data.versions = [...versions, ...data.versions.filter(old => !versions.some(v => v.prefix === old.prefix))];
      if (!allInboxes && !query && total !== null) {
        const account = data.folders.find(item => item.accountId === accountId);
        if (account?.folders.some(folder => folder.id === folderId && folder.total !== total)) {
          account.folders = account.folders.map(folder => folder.id === folderId ? { ...folder, total } : folder);
        }
      }
      const view = { accountId, allInboxes, folderId, query, total, head: state.head, history: state.history,
        next: state.messages.length === messages.length ? state.next : undefined,
        requested, messages: applyReadReceipts(data, [...messages], requested) };
      data.views = [view, ...data.views.filter(item => !sameScope(item, view))].slice(0, MAX_VIEWS);
      data.details = data.details.filter(key => !absent(key));
      data.views = data.views.filter(item => !item.messages.some(row => absent(row.key)));
    });
    removed.forEach(key => this.clearPrefix(key));
    return absent;
  }
  private remember(message: LocatedMailMessage) {
    this.bodies.set(message.key, message);
    if (this.bodies.size > MAX_MEMORY_DETAILS) this.bodies.delete(this.bodies.keys().next().value!);
  }
  saveDetail(message: LocatedMailMessage, mode: 'opened' | 'preview' = 'opened') {
    const at = cacheRequestTime();
    const binding = this.data.bindings[message.accountId] ?? 0;
    const valid = (data: Snapshot) => data.accounts.some(item => item.id === message.accountId)
      && binding === (data.bindings[message.accountId] ?? 0) && !data.versions.some(version => outdated(message.key, version));
    if (!valid(this.data)) return;
    this.remember(message);
    this.queueDetail(async storage => {
      if (!storage.writeDetail) return;
      if (!valid(decode(await storage.read()))) return;
      await storage.writeDetail(message.key, JSON.stringify({ binding, message }));
      // Another window may have disconnected this account while the body was in transit.
      const current = decode(await storage.read());
      if (!valid(current)) await storage.clearDetails?.(message.key);
    });
    this.change(data => {
      if (!valid(data)) return;
      if (!data.details.includes(message.key)) data.details = [...data.details, message.key];
      if (mode === 'preview') return;
      data.recentReads = data.recentReads.filter(item => item.key !== message.key).slice(-255);
      if (!message.unread) data.recentReads.push({ key: message.key, at });
      data.views = data.views.map(view => ({ ...view, messages: view.messages.map(row => row.key === message.key
        ? { ...row, unread: message.unread } : row) }));
    });
  }
}
