import type { LocatedMailMessage, LocatedMailSummary, MailAccount, MailFeatures, MailFolder, MailProvider } from './client';
import type { MailProviderMethods } from './providers';
import {
  canSaveDetail, folderPrefix, MailCacheRecords, outdated, type FolderVersion, type MailboxCacheStorage,
  type MailCacheEdit,
} from './cacheRecords';
import { olderRows } from './history';
export type { MailboxCacheStorage } from './cacheRecords';

interface Scope { allInboxes: boolean; accountId: string; folderId: string; query: string }
export interface MailCatalog { features: MailFeatures; providers: MailProvider[]; providerMethods: MailProviderMethods }
export interface MailPageAnchor { ids: string[]; end: string }
interface View extends Scope {
  messages: LocatedMailSummary[]; total: number | null; requested?: number; head?: MailPageAnchor; next?: string;
  history?: { depth: number; tail?: LocatedMailSummary };
}
export const cacheRequestTime = () => typeof performance !== 'undefined' && Number.isFinite(performance.timeOrigin)
  ? performance.timeOrigin + performance.now() : Date.now();
interface AccountFolders { accountId: string; folders: MailFolder[]; requested?: number }
interface CheckedRows { from: number; to: number; hasMore?: boolean }
interface Snapshot {
  version: 1; accounts: MailAccount[]; folders: AccountFolders[]; catalog: MailCatalog | null;
  directoryFetchedAt?: number; directoryVersion?: number;
  sources?: Record<string, string>;
  selection?: Scope & { at: number };
  views: View[]; details: string[]; accountRevision: number;
  recentReads: { key: string; at: number }[];
  bindings: Record<string, number>; versions: FolderVersion[];
  folderChecks?: Record<string, number>;
}
export const MAX_CACHED_MAIL_ROWS = 5000;
const MAX_VIEWS = 24, MAX_MEMORY_DETAILS = 64, MAX_CHARS = 4_000_000;
const DIRECTORY_TTL_MS = 5 * 24 * 60 * 60 * 1000;
// Refresh older provider catalogs once to discover newly available mailbox actions.
const DIRECTORY_VERSION = 4;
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
    else if (data.details.length) data.details = data.details.slice(0, Math.floor(data.details.length / 2));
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
  const removed = data.accounts.filter(item => !ids.has(item.id)).map(item => accountPrefix(item.id));
  data.accounts = accounts;
  data.accountRevision = revision;
  const selected = data.selection;
  if (selected && (selected.allInboxes ? accounts.length < 2 : !ids.has(selected.accountId))) delete data.selection;
  data.folders = data.folders.filter(item => ids.has(item.accountId));
  data.views = data.views.filter(view => view.allInboxes ? !changed : ids.has(view.accountId));
  if (changed && data.sources) {
    data.sources = Object.fromEntries(Object.entries(data.sources).filter(([id]) => ids.has(id)));
  }
  if (removed.length) {
    data.versions = data.versions.filter(version => !removed.some(prefix => version.prefix.startsWith(prefix)));
    for (const key of Object.keys(data.folderChecks ?? {})) {
      if (removed.some(prefix => key.startsWith(prefix))) delete data.folderChecks![key];
    }
  }
  if (changed) data.details = data.details.filter(key => accounts.some(account => key.startsWith(accountPrefix(account.id))));
  if (changed) data.recentReads = data.recentReads.filter(item => data.details.includes(item.key));
  return removed;
}
const accountPrefix = (id: string) => JSON.stringify([id]).slice(0, -1) + ',';
function folderVersions(messages: LocatedMailSummary[], requested: number) {
  const versions = new Map<string, FolderVersion>();
  for (const row of messages) {
    const validity = /^(\d+)\.\d+$/.exec(row.id)?.[1];
    const prefix = folderPrefix(row.accountId, row.folderId);
    if (validity && !versions.has(prefix)) versions.set(prefix, { prefix, validity, requested });
  }
  return [...versions.values()];
}
function applyReadReceipts(data: Snapshot, rows: LocatedMailSummary[], requested: number) {
  const confirmed = new Set(data.recentReads.filter(item => item.at >= requested).map(item => item.key));
  return confirmed.size ? rows.map(row => row.unread && confirmed.has(row.key) ? { ...row, unread: false } : row) : rows;
}

function readChanges(base: View | undefined, latest: View) {
  if (!base || latest.requested !== base.requested || latest.messages.length !== base.messages.length) return;
  const changed = new Map<string, LocatedMailSummary>();
  for (let i = 0; i < latest.messages.length; i++) {
    const row = latest.messages[i], previous = base.messages[i];
    // A prior append can have the same request time but a different prefix after a cross-window merge.
    if (row.key !== previous.key || row.source !== previous.source) return;
    if (row.unread !== previous.unread) changed.set(row.key, row);
  }
  return changed;
}

// A page validates only its own interval. A newer read or header in another window must survive
// even if the request for this older page started after that change.
function mergeChecked(state: View, checked: CheckedRows, base?: View, latest?: View): View | undefined {
  const { from, to } = checked;
  const { messages } = state;
  if (!latest) return from && base ? undefined : state;
  const hasTail = checked.hasMore ?? (to < messages.length || !!state.next || !!state.history);
  if (!from && !hasTail) return state;
  const changed = readChanges(base, latest);
  if (changed) {
    if (!changed.size || (!from && to === messages.length)) return state;
    return { ...state, messages: messages.map((row, i) => {
      if (i >= from && i < to) return row;
      const old = changed.get(row.key);
      return old && old.source === row.source ? old : row;
    }) };
  }
  const anchor = messages[from - 1];
  const at = from ? latest.messages.findIndex(row => row.key === anchor.key && row.source === anchor.source) : -1;
  if (from && at < 0) return;
  const prefix = latest.messages.slice(0, at + 1);
  const fresh = messages.slice(from, to);
  const keys = new Set(prefix.map(row => row.key));
  if (fresh.some(row => keys.has(row.key))) return;
  const confirmed = [...prefix, ...fresh];
  const older = hasTail ? olderRows(latest.messages, confirmed) : [];
  const rows = [...confirmed, ...older];
  const pending = older.length || (from && (latest.history || state.history));
  const history = pending ? { depth: latest.history?.depth ?? latest.messages.length, tail: rows.at(-1) } : undefined;
  return { ...state, messages: rows, history, head: from ? latest.head : state.head,
    next: history || to < messages.length ? undefined : state.next };
}

function inspectView(state: View, requested: number) {
  const { accountId, allInboxes, folderId, query, total } = state;
  const messages = state.messages.slice(0, MAX_CACHED_MAIL_ROWS);
  const complete = !state.history && !allInboxes && !query && state.messages.length === total
    && messages.length === total;
  const prefix = folderPrefix(accountId, folderId);
  const versions = folderVersions(messages, requested);
  const keys = new Set(messages.map(row => row.key));
  const absent = (key: string) => (complete && key.startsWith(prefix) && !keys.has(key)) ||
    versions.some(version => outdated(key, version));
  return { messages, complete, prefix, versions, absent };
}

export class MailboxCache {
  private data = empty();
  private bodies = new Map<string, LocatedMailMessage>();
  private ready = false;
  private records: MailCacheRecords<Snapshot>;
  constructor(private storage?: MailboxCacheStorage) {
    this.records = new MailCacheRecords(storage, { decode, encode });
  }
  async restore() {
    if (!this.ready && this.storage) {
      try {
        this.data = await this.records.restore();
      } catch { /* Unavailable device storage must not prevent an online session. */ }
    }
    this.ready = true;
    return this.data;
  }
  private change(edit: MailCacheEdit<Snapshot>) {
    const cleared = edit(this.data);
    if (cleared?.length) {
      for (const key of this.bodies.keys()) if (cleared.some(prefix => key.startsWith(prefix))) this.bodies.delete(key);
    }
    this.records.change(edit);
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
      if (message.key !== key || typeof message.body !== 'string') return;
      if (!canSaveDetail(this.data, { binding, message })) return;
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
    this.change(data => {
      if (requested < data.accountRevision) return;
      const removed = keepAccounts(data, accounts, requested);
      data.catalog = catalog;
      data.directoryVersion = DIRECTORY_VERSION;
      data.directoryFetchedAt = requested;
      return removed;
    });
  }
  accounts(accounts: MailAccount[], revision: number) {
    this.change(data => keepAccounts(data, accounts, revision));
  }
  remove(id: string, revision: number) {
    this.change(data => keepAccounts(data, data.accounts.filter(account => account.id !== id), revision));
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
      for (const key of Object.keys(data.folderChecks ?? {})) {
        if (key.startsWith(prefix)) delete data.folderChecks![key];
      }
      data.recentReads = data.recentReads.filter(item => !item.key.startsWith(prefix));
      return [prefix];
    });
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
  folderRequest(accountId: string) {
    return { requested: cacheRequestTime(), binding: this.data.bindings[accountId] ?? 0 };
  }
  saveFolders(accountId: string, folders: MailFolder[], request = this.folderRequest(accountId)) {
    const { binding, requested } = request;
    this.change(data => {
      if (!data.accounts.some(item => item.id === accountId)) return;
      const old = data.folders.find(item => item.accountId === accountId);
      if ((data.bindings[accountId] ?? 0) !== binding || (old?.requested ?? 0) > requested) return;
      const ids = new Set(folders.map(folder => folder.id));
      const newer = data.views.filter(view => view.accountId === accountId && (view.requested ?? 0) > requested);
      if (newer.some(view => !ids.has(view.folderId))) return;
      const totals = new Map(newer.filter(view => !view.query && view.total !== null)
        .map(view => [view.folderId, view.total!]));
      const current = totals.size ? folders.map(folder => totals.has(folder.id)
        ? { ...folder, total: totals.get(folder.id) } : folder) : folders;
      data.folders = [{ accountId, folders: current, requested },
        ...data.folders.filter(item => item.accountId !== accountId)];
      data.views = data.views.filter(item => item.accountId !== accountId || ids.has(item.folderId));
      data.details = data.details.filter(key => !key.startsWith(accountPrefix(accountId)) ||
        folders.some(item => key.startsWith(folderPrefix(accountId, item.id))));
      const removed = (old?.folders ?? []).filter(item => !ids.has(item.id))
        .map(item => folderPrefix(accountId, item.id));
      for (const prefix of removed) (data.folderChecks ??= {})[prefix] = requested;
      return removed;
    });
  }
  saveView(state: View, accounts: MailAccount[], requested: number, checked?: CheckedRows) {
    const { accountId, allInboxes, folderId, query, total } = state;
    const base = this.view(state);
    const local = inspectView(state, requested);
    const bindings = { ...this.data.bindings };
    const removed = this.data.details.filter(local.absent);
    this.change(data => {
      if (allInboxes ? !sameAccounts(accounts, data.accounts) : !data.accounts.some(a => a.id === accountId)) return;
      if (accounts.some(account => (allInboxes || account.id === accountId) &&
        (bindings[account.id] ?? 0) !== (data.bindings[account.id] ?? 0))) return;
      const latest = data.views.find(item => sameScope(item, state));
      if ((latest?.requested ?? 0) > requested) return;
      if (!allInboxes && (data.folderChecks?.[local.prefix] ?? 0) > requested) return;
      const merged = checked && data !== this.data ? mergeChecked(state, checked, base, latest) : state;
      if (!merged) return;
      const contents = merged === state ? local : inspectView(merged, requested);
      const { messages, versions, complete, prefix, absent } = contents;
      if (versions.some(version => data.versions.some(old => old.prefix === version.prefix &&
        old.requested > requested && old.validity !== version.validity))) return;
      data.versions = [...versions, ...data.versions.filter(old => !versions.some(v => v.prefix === old.prefix))];
      if (complete) (data.folderChecks ??= {})[prefix] = requested;
      if (!allInboxes && !query && total !== null) {
        const account = data.folders.find(item => item.accountId === accountId);
        if (account?.folders.some(folder => folder.id === folderId && folder.total !== total)) {
          account.folders = account.folders.map(folder => folder.id === folderId ? { ...folder, total } : folder);
        }
      }
      const view = { accountId, allInboxes, folderId, query, total, head: merged.head, history: merged.history,
        next: merged.messages.length === messages.length ? merged.next : undefined,
        requested, messages: applyReadReceipts(data, [...messages], requested) };
      data.views = [view, ...data.views.filter(item => !sameScope(item, view))].slice(0, MAX_VIEWS);
      data.details = data.details.filter(key => !absent(key));
      data.views = data.views.filter(item => !item.messages.some(row => absent(row.key)));
    });
    for (const key of removed) this.bodies.delete(key);
    return local.absent;
  }
  private remember(message: LocatedMailMessage) {
    this.bodies.set(message.key, message);
    if (this.bodies.size > MAX_MEMORY_DETAILS) this.bodies.delete(this.bodies.keys().next().value!);
  }
  detailStamp(row: Pick<LocatedMailMessage, 'accountId' | 'folderId'>) {
    const prefix = folderPrefix(row.accountId, row.folderId);
    return { binding: this.data.bindings[row.accountId] ?? 0, checked: this.data.folderChecks?.[prefix] ?? 0 };
  }
  saveDetail(message: LocatedMailMessage, mode: 'opened' | 'preview' = 'opened', stamp = this.detailStamp(message)) {
    const at = cacheRequestTime();
    const entry = { ...stamp, message };
    if (!canSaveDetail(this.data, entry)) return false;
    this.remember(message);
    if (mode === 'preview') {
      if (!this.data.details.includes(message.key)) this.data.details.push(message.key);
      this.records.preview(entry);
      return true;
    }
    const markOpened = (data: Snapshot) => {
      if (!canSaveDetail(data, entry)) return;
      if (!data.details.includes(message.key)) data.details.push(message.key);
      data.recentReads = data.recentReads.filter(item => item.key !== message.key).slice(-255);
      if (!message.unread) data.recentReads.push({ key: message.key, at });
      data.views = data.views.map(view => ({ ...view, messages: view.messages.map(row => row.key === message.key
        ? { ...row, unread: message.unread } : row) }));
    };
    markOpened(this.data);
    this.records.change(markOpened, entry);
    return true;
  }
}
