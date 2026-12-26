import type { DocumentSource, SaveStatus } from '../conversation/discoveryDocument';
import { folderContents, unchanged, type FolderContents } from '../library/contents';
import { LibraryFolders } from '../library/folders';
import { folderPreferences, type FolderPreferences } from '../library/preferences';
import { rootFolder, type TreeItem } from '../library/tree';
import { displayText as t } from '../localization/messages';
import { checkFile, copyName, exportName, isPackage, maxWorkbookBytes, outdated, workbookName,
  type PickedWorkbook, type WorkbookFiles,
  type WorkbookInfo, type WorkbookIssue, type WorkbookStore } from './model';
import type { EditorCommand, EditorEvent } from './protocol';
import { FileSession } from './session';
import type { Reconciliation } from './reconcile';
import { localStore, type WorkbookDatabase } from './store';
import { isRecent, RecentWorkbooks } from './recent';
import { WorkbookCacheError, WorkbookSync, type WorkbookAccount } from './sync';
import { InvalidWorkbook } from './transfer';

export interface LibraryOptions {
  scope?: string;
  preferences?: FolderPreferences;
  store: WorkbookStore;
  recentDb?: WorkbookDatabase;
  account?: WorkbookAccount;
  files: WorkbookFiles;
  randomId(): string;
}

type Options = Omit<WorkbookAccount, 'directory'> & Partial<Pick<WorkbookAccount, 'directory'>>
  & Pick<LibraryOptions, 'scope' | 'preferences' | 'files' | 'recentDb'>;

export function createWorkbookLibrary({ db, peers, directory, randomId, ...options }: Options) {
  const account = directory && { db, peers, directory, randomId };
  return new WorkbookLibrary({ store: localStore(db, account?.randomId), account, ...options, randomId });
}

export class WorkbookLibrary {
  private listeners = new Set<() => void>();
  private version = 0;
  private generation = 0;
  private channel?: (command: EditorCommand) => void;
  private sync?: WorkbookSync;
  private transfer?: AbortController;
  private readGeneration = 0;
  private retryRead?: () => Promise<unknown>;
  readonly folders: LibraryFolders;
  readonly recents?: RecentWorkbooks;
  rows: WorkbookInfo[] = [];
  loaded = false;
  busy = false;
  issue?: WorkbookIssue;
  session?: FileSession;

  constructor(private options: LibraryOptions) {
    if (options.recentDb) this.recents = new RecentWorkbooks(options.recentDb, failed => {
      if (failed && !this.issue) this.notify('recentFailed');
      else if (!failed && this.issue === 'recentFailed') this.notify();
      else this.emit();
    });
    this.folders = new LibraryFolders({
      scope: options.scope ?? 'local', newId: options.randomId, directory: options.account?.directory,
      preferences: options.preferences ?? folderPreferences('workbooks'),
    }, {
      changed: () => this.emit(), schedule: () => this.sync?.schedule(), notify: issue => this.notify(issue),
      clearNotice: issue => { if (this.issue === issue) this.notify(); },
    });
    if (options.account) this.sync = new WorkbookSync(options.account, this.folders, {
      changed: () => this.emit(),
      reconciled: (before, change) => this.reconcile(before, change),
    });
  }

  connect() {
    const disconnect = this.sync?.connect();
    return () => { this.cancelFetch(); disconnect?.(); };
  }

  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => { this.listeners.delete(notify); };
  };
  snapshot = () => this.version;
  private emit() {
    this.version++;
    for (const notify of this.listeners) notify();
  }

  get current() { return this.session?.info; }
  get signedIn() { return !!this.sync; }
  get saving() { return !!this.session?.saving || !!this.session?.editing; }
  get syncing() { return !!this.sync?.syncing; }
  get offline() { return !!this.sync?.offline; }
  get fetching() { return !!this.transfer; }
  get stale() {
    const current = this.current;
    if (!this.signedIn || !current?.version || isRecent(current.id)) return;
    const row = this.rows.find(item => item.id === current.id);
    if (!row) return 'removed';
    if (row.version !== current.version || outdated(row)) return 'newer';
  }
  get attached() { return !!this.channel; }
  get locked() { return this.busy || !!(this.session && !this.session.ready); }
  notify(issue?: WorkbookIssue, retryRead?: () => Promise<unknown>) {
    this.retryRead = retryRead;
    this.issue = issue;
    this.emit();
  }

  private async load() {
    try {
      do {
        const previous = this.rows;
        const rows = await this.options.store.list();
        // Startup sync can publish a partial list during the first read. Retry until we
        // have a complete snapshot. Later refreshes can just discard a stale read.
        if (this.rows !== previous) continue;
        this.rows = rows.sort((a, b) => b.updated - a.updated);
        this.loaded = true;
        if (this.issue === 'loadFailed' && !this.retryRead) this.issue = undefined;
        this.emit();
      } while (!this.loaded);
    } catch { this.notify('loadFailed'); }
  }

  async refresh() {
    await Promise.all([this.load(), this.recents?.refresh()]);
    if (this.loaded) await this.sync?.refresh();
  }

  private reconcile(before: WorkbookInfo | undefined, { info, fork, notice }: Reconciliation) {
    const session = this.session;
    if (session && before && session.info.id === before.id && session.info.version === before.version) {
      const sameBody = info?.sync?.local && info.sync.local.key === before.sync?.local?.key;
      if (fork) session.rename(fork);
      else if (info && info.version === before.version) session.info = info;
      else if (info && sameBody && !outdated(info)) session.rename(info);
    }
    if (notice) this.issue = notice;
    const id = before?.id ?? info?.id;
    const rows = this.rows.filter(item => item.id !== id);
    if (info && info.sync?.pending !== 'delete') rows.push(info);
    if (fork) rows.push(fork);
    this.rows = rows.sort((a, b) => b.updated - a.updated);
    this.emit();
  }

  private update = (info: WorkbookInfo) => {
    this.rows = [info, ...this.rows.filter(item => item.id !== info.id)];
    this.sync?.schedule();
    this.emit();
  };

  private async run<T>(failure: WorkbookIssue, operation: () => Promise<T>) {
    if (this.locked || !this.loaded) return;
    this.busy = true;
    this.emit();
    try { return await operation(); }
    catch { this.notify(failure); }
    finally { this.busy = false; this.emit(); }
  }

  private fresh(name: string): WorkbookInfo {
    return { id: this.options.randomId(), name, version: 0, updated: Date.now(), sheet: 0 };
  }

  private start(info: WorkbookInfo, bytes?: Uint8Array, parentId = rootFolder) {
    this.retryRead = undefined;
    const key = String(++this.generation);
    this.session = new FileSession(key, { info, bytes }, {
      store: this.options.store,
      changed: saved => {
        this.update(saved);
        // Wait for the first successful snapshot. A cancelled import must leave no placement.
        if (!parentId) return;
        if (this.folders.index.folders.has(parentId)) this.folders.place([saved.id], parentId);
        else this.folders.changedElsewhere();
        parentId = rootFolder;
      },
      issue: issue => {
        if (issue || this.issue === 'saveFailed' || this.issue === 'blocked') this.notify(issue);
      },
      send: message => this.channel?.(message),
      copy: name => this.fresh(copyName(name)),
    });
    if (this.issue !== 'conflict') this.issue = undefined;
    this.channel?.(this.session.input);
    this.emit();
  }

  attach(send: (command: EditorCommand) => void) {
    this.channel = send;
    if (this.session) send(this.session.input);
    return () => { if (this.channel === send) this.channel = undefined; };
  }

  /** The frame never started. Leave the list usable and retain an unvalidated import only for retry. */
  editorUnavailable() {
    const pending = this.session;
    if (!pending || pending.ready || this.attached) return;
    this.session = undefined;
    if (pending.info.version) {
      const { id } = pending.info;
      return this.notify('loadFailed', () => this.open(id));
    }
    this.notify('loadFailed', async () => {
      if (this.locked || this.session) return;
      this.session = pending;
      this.channel?.(pending.input);
      this.notify();
    });
  }

  editorFailed() {
    if (!this.session) return;
    if (this.session.ready) return this.notify('saveFailed');
    this.session = undefined;
    this.channel = undefined;
    this.notify('importFailed');
  }

  receive(event: Exclude<EditorEvent, { type: 'ready' | 'action' }>) {
    if (event.key !== this.session?.key) return;
    if (event.type === 'failed' && event.reason === 'importFailed') {
      return this.editorFailed();
    }
    const { info, ready } = this.session;
    this.session.receive(event);
    if (event.type === 'opened' && !ready && isRecent(info.id)) void this.recents?.reopened(info);
    this.emit();
  }

  flush() { return this.session?.flush() ?? Promise.resolve(true); }

  private close() {
    this.session = undefined;
    this.channel?.({ type: 'close' });
  }

  leave(afterClose?: () => void) {
    return this.run('saveFailed', async () => {
      if (await this.flush()) {
        this.close();
        afterClose?.();
      }
    });
  }

  create(parentId = rootFolder) {
    return this.run('saveFailed', async () => {
      if (!await this.flush()) return;
      const names = new Set(this.rows.map(row => row.name));
      let number = 1;
      const name = () => t('client.workbooks.untitled', { number });
      while (names.has(name())) number++;
      this.start(this.fresh(name()), undefined, parentId);
    });
  }

  cancelFetch() {
    // A page or account can close while the local lookup is still in flight.
    this.readGeneration++;
    this.transfer?.abort();
  }

  retry() {
    if (this.retryRead) return this.retryRead();
    if (this.issue === 'saveFailed' && this.session?.saving) return this.flush();
    this.notify();
    return this.refresh();
  }

  private async read(id: string, action: 'open' | 'latest' | 'export' | 'reference') {
    const generation = this.readGeneration;
    const cached = await this.options.store.read(id);
    if (generation !== this.readGeneration) return;
    if (cached && !outdated(cached.info)) return cached;
    const row = cached?.info ?? this.rows.find(item => item.id === id);
    const entry = row?.sync?.remote;
    if (!entry || !this.sync) {
      this.notify('changed');
      await this.load();
      return;
    }
    if (cached && this.offline && action === 'open') return cached;
    const controller = new AbortController();
    this.transfer = controller;
    this.notify();
    try {
      const data = await this.sync.fetch(entry, controller.signal);
      if (controller.signal.aborted) return;
      if (data) this.reconcile(row, { info: data.info });
      else { this.notify('changed'); await this.load(); }
      return data;
    } catch (error) {
      if (controller.signal.aborted) return;
      if (cached && action === 'open') return cached;
      const issue = error instanceof WorkbookCacheError ? 'saveFailed'
        : error instanceof InvalidWorkbook ? 'invalid' : 'missing';
      // A retry after leaving the page must never attach to a different conversation.
      const retry = () => action === 'export' ? this.exportFile(id) : this.open(id, action === 'latest');
      this.notify(issue, action === 'reference' ? undefined : retry);
    } finally {
      this.transfer = undefined;
      this.emit();
    }
  }

  open(id: string, latest = false) {
    return this.run('loadFailed', async () => {
      if (isRecent(id)) {
        const generation = this.readGeneration;
        const data = await this.recents?.read(id);
        if (generation !== this.readGeneration) return;
        if (!data) {
          await this.recents?.refresh();
          return this.notify('changed');
        }
        if (await this.flush()) this.start(data.info, data.bytes);
        return;
      }
      if (id === this.current?.id && !latest) return;
      const data = await this.read(id, latest ? 'latest' : 'open');
      if (!data) return;
      // Finish the read before flushing so any typing during a slow lookup also reaches disk.
      if (await this.flush() && (!latest || this.current?.id === id)) this.start(data.info, data.bytes);
    });
  }

  saveRecentCopy() {
    const preview = this.session;
    if (!preview || !isRecent(preview.info.id) || !preview.backup) return;
    const bytes = preview.backup;
    const name = copyName(workbookName(preview.info.name)) + '.xlsx';
    return this.importFile(async () => ({ name, size: bytes.length, read: async () => bytes }));
  }

  removeRecent(id?: string) {
    return this.run('recentFailed', async () => {
      await this.recents?.remove(id);
      const current = this.current?.id;
      if (current && isRecent(current) && !this.recents?.rows.some(row => row.id === current)) this.close();
    });
  }

  importFile(pick: () => Promise<PickedWorkbook | undefined> = this.options.files.pick, parentId = rootFolder) {
    return this.run('importFailed', async () => {
      const file = await pick();
      if (!file) return;
      const issue = checkFile(file);
      if (issue) return this.notify(issue);
      const bytes = await file.read();
      if (bytes.length !== file.size || !isPackage(bytes)) return this.notify('fileType');
      if (await this.flush()) this.start(this.fresh(workbookName(file.name)), bytes, parentId);
    });
  }

  private async copyFile(id: string, action: 'export' | 'reference') {
    const session = this.session;
    if (session && session.info.id === id) {
      if (!await session.flush() && this.issue !== 'saveFailed') return;
      if (!session.backup) { this.notify('saveFailed'); return; }
      return { name: exportName(session.info.name), bytes: session.backup };
    }
    const data = isRecent(id) ? await this.recents?.read(id) : await this.read(id, action);
    if (data) return { name: exportName(data.info.name), bytes: data.bytes };
  }

  copyForReference(id: string) {
    return this.run('loadFailed', () => this.copyFile(id, 'reference'));
  }

  documentSource(id: string): DocumentSource {
    return { id, read: async signal => {
      if (isRecent(id) || this.locked || signal.aborted) return;
      const session = this.session?.info.id === id ? this.session : undefined;
      if (session && (session.editing || session.saving || !session.backup)) return;
      const data = await this.options.store.read(id);
      if (!data || signal.aborted || outdated(data.info)) return;
      if (session && session.info.version !== data.info.version) return;
      return { bytes: data.bytes, replace: bytes => this.replaceDocument(data.info, bytes, signal) };
    } };
  }

  /** WorkbookStore atomically rejects another tab's edit, deletion or newer server version. */
  private async replaceDocument(before: WorkbookInfo, bytes: Uint8Array, signal: AbortSignal): Promise<SaveStatus> {
    if (!isPackage(bytes) || bytes.length > maxWorkbookBytes) return 'invalid';
    const session = this.session?.info.id === before.id ? this.session : undefined;
    if (this.locked || signal.aborted || session?.editing || session?.saving
      || (session && session.info.version !== before.version)) return 'changed';
    const result = await this.run('saveFailed', async () => {
      const next = { ...before, updated: Date.now(), version: before.version + 1 };
      if (!await this.options.store.write(next, bytes)) return 'changed';
      if (signal.aborted) return 'unavailable';
      this.update(next);
      if (session && this.session === session && !session.editing && !session.saving) this.start(next, bytes);
      return 'saved';
    });
    return result ?? 'unavailable';
  }

  async exportFile(id: string) {
    return !!await this.run('exportFailed', async () => {
      const file = await this.copyFile(id, 'export');
      return !!file && await this.options.files.save(file.name, file.bytes) === undefined;
    });
  }

  rename(row: WorkbookInfo, input: string) {
    if (isRecent(row.id)) return Promise.resolve();
    return this.run('saveFailed', async () => {
      const name = workbookName(input);
      if (!name || name === row.name) return;
      const current = row.id === this.current?.id;
      if (current && !await this.flush()) return;
      const before = current ? this.session!.info : row;
      if (before.id !== row.id) return;
      const after = { ...before, name, updated: Date.now(), version: before.version + 1 };
      if (!await this.options.store.write(after)) { this.notify('changed'); return this.refresh(); }
      if (current) this.session?.rename(after);
      this.update(after);
    });
  }

  move(item: TreeItem, destination: string) {
    if (this.locked || (item.kind !== 'folder' && !this.rows.some(row => row.id === item.id))) return false;
    return this.folders.move(item, destination);
  }

  folderRemoval(id: string) {
    const snapshot = folderContents(this.folders.index, id, this.rows);
    return snapshot && { title: snapshot.folder.title, remove: () => this.removeFolder(snapshot) };
  }

  private removeFolder(snapshot: FolderContents<WorkbookInfo>) {
    return this.run('saveFailed', async () => {
      const active = this.current && snapshot.files.has(this.current.id);
      if (active && !await this.flush()) return;
      this.folders.refreshLocal();
      const now = folderContents(this.folders.index, snapshot.folder.id, this.rows);
      const same = unchanged(snapshot, now, (before, after) => before.version === after.version);
      if (!same || !await this.options.store.removeBatch([...snapshot.files.values()])) {
        this.folders.changedElsewhere();
        return this.refresh();
      }
      if (active) this.close();
      this.rows = this.rows.filter(item => !snapshot.files.has(item.id));
      this.folders.remove(snapshot.ids);
    });
  }

  remove(row: WorkbookInfo) {
    if (isRecent(row.id)) return this.removeRecent(row.id);
    return this.run('saveFailed', async () => {
      const current = row.id === this.current?.id;
      if (current && !await this.flush()) return;
      const before = current ? this.current! : row;
      if (before.id !== row.id || !await this.options.store.remove(before)) {
        this.notify('changed');
        return this.refresh();
      }
      if (current) this.close();
      this.rows = this.rows.filter(item => item.id !== row.id);
      if (this.folders.index.parents.has(row.id)) this.folders.place([row.id], rootFolder);
      this.sync?.schedule();
    });
  }
}
