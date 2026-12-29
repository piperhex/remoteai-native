import type { LibraryFolders } from '../library/folders';
import { subscribeDirectory } from '../realtime/topicStore';
import { parseDirectory, parseReply, uuid, type ReplicaDirectory, type ReplicaEntry } from '../replicas/model';
import { matchesEntry } from '../replicas/reconcile';
import type { WorkbookData, WorkbookInfo } from './model';
import { pending, projection, reconcileWorkbook, type Reconciliation } from './reconcile';
import type { WorkbookDatabase } from './store';
import { receiveWorkbook, workbookKey, workbookSource, type WorkbookPeers } from './transfer';

export const workbooksPath = '/api/v1/workbooks';
const publishDelay = 950;

export class WorkbookCacheError extends Error {}

export interface WorkbookAccount {
  db: WorkbookDatabase;
  peers: WorkbookPeers;
  directory: ReplicaDirectory;
  randomId(): string;
}

interface Events {
  changed(): void;
  reconciled(before: WorkbookInfo | undefined, result: Reconciliation): void;
}

export class WorkbookSync {
  private lifetime = new AbortController();
  private scheduled?: ReturnType<typeof setTimeout>;
  private flight?: Promise<void>;
  private queued = false;
  private notified = false;
  offline = false;

  constructor(private account: WorkbookAccount, private folders: LibraryFolders, private events: Events) {}

  get syncing() { return !!this.flight; }

  connect() {
    if (this.lifetime.signal.aborted) this.lifetime = new AbortController();
    const { peers, db } = this.account;
    const detach = peers.bindWorkbookSource(workbookSource(db, this.lifetime.signal));
    const signal = this.lifetime.signal;
    const stop = subscribeDirectory('workbooks', () => {
      // An inactive list still owns its queued edits. Reconnects include a directory snapshot.
      if (this.flight) this.notified = true;
      else if (this.offline) void this.resumePending(signal);
    });
    void this.resumePending(signal);
    return () => {
      stop();
      this.lifetime.abort();
      clearTimeout(this.scheduled);
      this.scheduled = undefined;
      this.queued = false;
      this.notified = false;
      detach();
    };
  }

  // Changes must survive restarting offline and reconnecting without reopening the page.
  private async resumePending(signal: AbortSignal) {
    try {
      const rows = await this.account.db.list();
      const dirty = this.folders.dirty || rows.some(pending);
      if (dirty && !signal.aborted && !this.flight && !this.scheduled) this.schedule();
    } catch { /* The list reports local storage failures when opened. */ }
  }

  schedule() {
    if (this.lifetime.signal.aborted) return;
    clearTimeout(this.scheduled);
    this.scheduled = setTimeout(() => void this.refresh(), publishDelay);
  }

  refresh(): Promise<void> {
    clearTimeout(this.scheduled);
    this.scheduled = undefined;
    const { signal } = this.lifetime;
    if (signal.aborted) return Promise.resolve();
    if (this.flight) { this.queued = true; return this.flight; }
    this.notified = false;
    this.flight = this.sync(signal).catch(() => {
      if (!signal.aborted) this.offline = true;
    }).finally(() => {
      this.flight = undefined;
      if (!signal.aborted) this.events.changed();
      if (this.queued) { this.queued = false; void this.refresh(); }
      else if (this.offline && this.notified && !signal.aborted) void this.resumePending(signal);
    });
    this.events.changed();
    return this.flight;
  }

  private async adopt(entry: ReplicaEntry, signal: AbortSignal) {
    let before: WorkbookInfo | undefined, result: Reconciliation | undefined;
    const { db, randomId } = this.account;
    await db.mutate(entry.id, row => {
      if (signal.aborted) return;
      before = row;
      result = reconcileWorkbook(row, entry, randomId);
      return result;
    });
    if (!result || signal.aborted) return;
    this.events.reconciled(before, result);
    if (result.fork || result.info?.sync?.pending) this.schedule();
  }

  private async sync(signal: AbortSignal) {
    const { db, directory } = this.account;
    const listing = await directory.list();
    const entries = parseDirectory(listing);
    if (signal.aborted) return;
    this.offline = false;
    const rows = await db.list();
    const snapshot = new Map(rows.map(row => [row.id, row]));
    let changed = false;
    for (const entry of entries) {
      if (signal.aborted) return;
      const row = snapshot.get(entry.id);
      if ((!row && entry.deleted) || (row?.sync?.remote?.revision ?? 0) >= entry.revision) continue;
      await this.adopt(entry, signal);
      changed = true;
    }
    // On an upgrade the newest existing workbook should appear first on other devices as well.
    const changes = (changed ? await db.list() : rows).filter(pending).sort((a, b) => a.updated - b.updated);
    for (const row of changes) {
      if (signal.aborted) return;
      // An unreadable legacy file must not prevent later workbooks from syncing.
      try { await this.publish(row, signal); }
      catch { if (!signal.aborted) this.offline = true; }
    }
    if (!signal.aborted) await this.folders.sync(listing, () => !signal.aborted);
  }

  private async prepare(row: WorkbookInfo, signal: AbortSignal) {
    const { db, randomId } = this.account;
    if (!uuid.test(row.id)) throw new Error('invalid-id');
    const existing = row.sync?.local;
    if (projection(row)) return existing;
    const data = await db.read(row.id);
    if (!data) throw new Error('missing-package');
    if (data.info.version !== row.version || signal.aborted) return;
    const salt = existing?.salt ?? randomId();
    const key = await workbookKey(salt, data.info.sheet, data.bytes, signal);
    return { salt, key };
  }

  private async publish(row: WorkbookInfo, signal: AbortSignal) {
    const { db, directory } = this.account;
    const preparedKey = await this.prepare(row, signal);
    if (signal.aborted) return;
    let prepared: WorkbookInfo | undefined;
    // Persist the exact HTTP projection before sending. A lost acknowledgement can
    // then be recognized after a restart, even if a newer edit is already on disk.
    await db.mutate(row.id, current => {
      if (signal.aborted || !current || current.version !== row.version || !pending(current)) return;
      if (current.sync?.remote?.revision !== row.sync?.remote?.revision) return;
      // Another tab may have prepared this same legacy row with its own random salt.
      const local = current.sync?.local?.key ? current.sync.local : preparedKey;
      const sync = { ...current.sync, local, pending: current.sync?.pending ?? 'save' as const };
      const change = projection({ ...current, sync });
      if (!change) return;
      const { remote } = sync;
      const unchanged = remote && matchesEntry(change, remote);
      prepared = unchanged ? { ...current, updated: remote.modified, sync: { remote, local } }
        : { ...current, sync: { ...sync, outgoing: change } };
      return { info: prepared };
    });
    if (signal.aborted || !prepared) return;
    const outgoing = prepared.sync?.outgoing;
    if (!outgoing) return this.events.reconciled(row, { info: prepared });
    const reply = await directory.put(row.id, outgoing);
    if (!signal.aborted) await this.adopt(parseReply(reply, row.id, outgoing), signal);
  }

  /** A version fetched during a rename keeps the new name. Never replace an intervening edit. */
  async fetch(entry: ReplicaEntry, signal: AbortSignal): Promise<WorkbookData | undefined> {
    const { db, peers } = this.account;
    const { bytes, sheet, local } = await receiveWorkbook(entry, peers, signal);
    let info: WorkbookInfo | undefined;
    await db.mutate(entry.id, before => {
      if (!before || signal.aborted || this.lifetime.signal.aborted) return;
      const { sync } = before;
      if (sync?.remote?.versionKey !== entry.versionKey || sync.pending === 'delete' || sync.pending === 'save') return;
      info = { ...before, version: before.version + 1, sheet, sync: { ...sync, local } };
      return { info, bytes };
    }).catch(() => { throw new WorkbookCacheError(); });
    return info && !signal.aborted ? { info, bytes } : undefined;
  }
}
