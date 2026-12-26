import type { DocumentSource, SaveStatus } from '../conversation/discoveryDocument';
import { decodeChatUtf8 } from '../remote-chat/utf8';
import { folderContents, unchanged, type FolderContents } from '../library/contents';
import { LibraryFolders, type FolderNotice } from '../library/folders';
import { folderPreferences } from '../library/preferences';
import { rootFolder, type TreeItem } from '../library/tree';
import { displayText as t } from '../localization/messages';
import { cleanTitle, currentCopy, currentEntry, parseDirectory, parseReply, type BindSource, type ReplicaEntry,
  type ReplicaFormat, type ReplicaOptions, type ReplicaRecord, type Selection } from './model';
import { fitsTransfer, receiveReplica, replicaSource } from './transfer';
import { matchesEntry, publishedFields, reconcile, reconcileTab } from './reconcile';

const publishDelay = 950;
export type ReplicaNotice = 'conflict' | 'changed' | 'missing' | 'invalid' | 'renameFailed' | FolderNotice;

export class ReplicaLibrary<Body extends object, Options extends ReplicaOptions<Body>, Action extends string = never> {
  readonly folders: LibraryFolders;
  private readonly rows = new Map<string, ReplicaRecord<Body>>();
  private readonly listeners = new Set<() => void>();
  private readonly unsaved = new Set<string>();
  private writes = Promise.resolve();
  private loading?: Promise<void>;
  private flight?: Promise<void>;
  private scheduled?: ReturnType<typeof setTimeout>;
  private transfer?: AbortController;
  private queued = false;
  private generation = 0;
  private closed = false;
  private tick = 0;
  loaded = false;
  offline = false;
  storageError = false;
  notice?: ReplicaNotice | Action;
  private activeId?: string;
  // Increment only for a different document, never when acknowledging an edit.
  editorKey = 0;

  constructor(readonly options: Options, private readonly format: ReplicaFormat<Body>,
    private readonly bind: BindSource, private readonly selection?: Selection) {
    const preferences = options.preferences ?? folderPreferences(format.kind);
    this.folders = new LibraryFolders({ ...options, preferences }, {
      changed: () => this.emit(), schedule: () => this.schedule(), notify: issue => this.notify(issue),
      clearNotice: issue => { if (this.notice === issue) this.notify(); },
    });
  }
  snapshot = () => this.tick;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  protected emit() { this.tick++; this.listeners.forEach(fn => fn()); }
  notify(value?: ReplicaNotice | Action) { this.notice = value; this.emit(); }
  get signedIn() { return !!this.options.directory; }
  get syncing() { return !!this.flight; }
  get fetching() { return !!this.transfer; }
  get active() { return this.activeId; }
  get selected() { return this.active ? this.rows.get(this.active) : undefined; }
  get saving() { return this.unsaved.size > 0; }

  connect() {
    this.closed = false;
    const detach = this.bind(replicaSource(this.options.store, this.format));
    return () => {
      this.closed = true;
      this.generation++;
      clearTimeout(this.scheduled);
      this.transfer?.abort();
      this.transfer = undefined;
      detach();
    };
  }

  entries(query = '') {
    const text = query.trim().toLowerCase();
    return Array.from(this.rows.values()).filter(row => {
      const entry = currentEntry(row);
      const copy = currentCopy(row);
      if (!entry || entry.deleted) return false;
      return !text || this.format.title(entry.title).toLowerCase().includes(text)
        || !!(copy && this.format.matches?.(copy, text));
    }).sort((a, b) => currentEntry(b)!.modified - currentEntry(a)!.modified || a.id.localeCompare(b.id));
  }

  load() {
    if (!this.loading) {
      this.loading = this.options.store.list().then(rows => {
        for (const row of rows) this.rows.set(row.id, row);
        const id = this.selection?.read();
        const row = id && this.rows.get(id);
        // Only resume an available local copy. A missing replica still needs an explicit download.
        if (row && currentCopy(row) && !currentEntry(row)?.deleted) this.activeId = row.id;
        else if (id) this.selection?.save();
        this.loaded = true;
        this.storageError = false;
        this.emit();
      }).catch(() => {
        this.loading = undefined;
        this.storageError = true;
        this.emit();
      });
    }
    return this.loading;
  }

  private save(records: ReplicaRecord<Body>[]) {
    for (const record of records) {
      this.rows.set(record.id, record);
      this.unsaved.add(record.id);
    }
    // Keep editing responsive and serialize disk writes, independent of network latency.
    this.writes = this.writes.then(async () => {
      const current = records.filter(record => this.rows.get(record.id) === record);
      if (!current.length) return;
      try {
        const conflicts = await this.options.store.write(current);
        for (const record of current) {
          if (this.rows.get(record.id) === record) this.unsaved.delete(record.id);
        }
        for (const disk of conflicts ?? []) this.mergeTab(disk);
        if (!this.unsaved.size) this.storageError = false;
      } catch { this.storageError = true; }
      this.emit();
    });
    this.emit();
    return this.writes;
  }

  private mergeTab(disk: ReplicaRecord<Body>) {
    const row = this.rows.get(disk.id)!;
    const { rows, notice } = reconcileTab(row, disk, this.options.newId, this.format);
    this.rows.set(disk.id, disk);
    this.unsaved.delete(disk.id);
    if (this.active === disk.id) {
      if (notice === 'conflict' && (row.draft || row.outgoing)) this.remember(rows[0].id);
      else if (currentEntry(disk)?.deleted) this.leave();
      else if (currentCopy(row)?.salt !== currentCopy(disk)?.salt) this.editorKey++;
    }
    if (notice) this.notice = notice;
    const changes = rows.filter(value => value !== disk);
    if (changes.length) void this.save(changes);
    if (notice === 'conflict') this.schedule();
  }

  protected schedule() {
    if (!this.signedIn || this.closed) return;
    clearTimeout(this.scheduled);
    this.scheduled = setTimeout(() => void this.refresh(), publishDelay);
  }

  create(documents: (Body & { title: string })[] = [{ ...this.format.empty, title: '' }]) {
    if (!this.loaded || !documents.length) return [];
    const { newId } = this.options;
    const now = Date.now();
    const records = documents.map((document, index) => ({
      id: newId(),
      draft: { ...document, title: cleanTitle(document.title), salt: newId(), modified: now - index,
        revision: 0, deleted: false },
    }));
    this.select(records[0].id);
    void this.save(records);
    this.schedule();
    return records.map(record => record.id);
  }

  async copyForExport(id: string, signal: AbortSignal, latest = false) {
    const row = this.record(id);
    if (!row || signal.aborted) return;
    const copy = currentCopy(row);
    if (!row.remote || (copy && (!latest || copy.revision >= row.remote.revision))) return copy;
    // Exporting another row must not replace the editor or change the saved selection.
    const result = await receiveReplica(row.remote, this.options, signal, this.format);
    if (!signal.aborted && this.rows.get(id) === row) return result;
  }

  /** Read a fresh body by ID without selecting it or exposing private synchronization metadata. */
  documentSource(id: string): DocumentSource {
    return { id, read: async signal => {
      await this.writes;
      const row = this.record(id);
      if (!row || this.closed || this.unsaved.has(id)) return;
      const copy = await this.copyForExport(id, signal, true);
      if (!copy || this.record(id) !== row || signal.aborted) return;
      return { bytes: this.format.serialize(copy), replace: async bytes => {
        let body: Body;
        try { body = this.format.parse(decodeChatUtf8(bytes)); }
        catch { return 'invalid'; }
        const draft = { ...copy, ...body, salt: this.options.newId(), modified: Date.now() };
        if (!fitsTransfer(draft, this.format)) return 'invalid';
        return this.replaceDocument(row, { ...row, draft }, signal);
      } };
    } };
  }

  /** A failed agent write must not create an unsaved edit in the active editor. */
  private replaceDocument(row: ReplicaRecord<Body>, next: ReplicaRecord<Body>, signal: AbortSignal) {
    const write = this.writes.then(async (): Promise<SaveStatus> => {
      if (this.closed || signal.aborted || this.record(row.id) !== row) return 'changed';
      const conflicts = await this.options.store.write([next]);
      if (this.record(row.id) !== row || this.closed || signal.aborted) return 'changed';
      if (conflicts?.length) {
        this.mergeTab(conflicts[0]);
        this.emit();
        return 'changed';
      }
      this.rows.set(row.id, next);
      if (this.active === row.id) this.editorKey++;
      this.emit();
      this.schedule();
      return 'saved';
    });
    this.writes = write.then(() => undefined, () => undefined);
    return write;
  }

  record(id: string) {
    const row = this.rows.get(id);
    const entry = row && currentEntry(row);
    return entry && !entry.deleted ? row : undefined;
  }

  async renameEntry(id: string, name: string) {
    const row = this.record(id);
    const title = cleanTitle(name).trim();
    if (this.closed || !row || !title || title === this.format.title(currentEntry(row)!.title)) return false;
    const copy = currentCopy(row);
    if (copy && (!row.remote || copy.revision >= row.remote.revision)) {
      this.update(title, undefined, row);
      return true;
    }
    return this.renameRemote(row, title);
  }

  private async renameRemote({ id, remote }: ReplicaRecord<Body>, title: string) {
    // A directory-only rename must keep the remote body key, even if an older copy is available locally.
    const { directory } = this.options;
    if (!directory || !remote) return false;
    const generation = this.generation;
    const { versionKey, revision } = remote;
    const change = { versionKey, revision, title, deleted: false };
    const result = await directory.put(id, change);
    const entry = parseReply(result, id, change);
    const current = this.record(id);
    if (!current || generation !== this.generation) return false;
    this.adopt(current, entry);
    const latest = this.record(id)?.remote;
    return !!latest && matchesEntry(change, latest);
  }

  protected update(name?: string, body?: Body, row = this.selected) {
    if (!row) return;
    const copy = currentCopy(row);
    if (!copy || copy.deleted) return;
    const title = name === undefined ? copy.title : cleanTitle(name);
    const changed = body && this.format.serialize(body) !== this.format.serialize(copy);
    if (title === copy.title && !changed) return;
    const salt = changed ? this.options.newId() : copy.salt;
    const draft = { ...copy, ...body, title, salt, modified: Date.now() };
    if (row.remote && copy.revision < row.remote.revision) {
      this.adopt({ ...row, remote: undefined, draft }, row.remote);
    } else void this.save([{ ...row, draft }]);
    this.schedule();
  }

  displayName(row: ReplicaRecord<Body>) {
    return this.format.title(currentEntry(row)!.title);
  }

  // Publishing a draft can acknowledge the same content under a new revision while a dialog is open.
  sameTarget = (target: ReplicaRecord<Body>, latest?: ReplicaRecord<Body>) => {
    if (!latest) return false;
    const before = currentEntry(target)!;
    const after = currentEntry(latest)!;
    if (before === after) return true;
    if (this.displayName(target) !== this.displayName(latest)) return false;
    if ('versionKey' in before) return 'versionKey' in after && before.revision === after.revision;
    const copy = currentCopy(latest);
    return before.salt === copy?.salt && copy.revision === after.revision;
  };

  createIn(parentId: string, documents?: (Body & { title: string })[]) {
    if (parentId && !this.folders.index.folders.has(parentId)) return this.notify('folderChanged');
    const ids = this.create(documents);
    if (parentId) this.folders.place(ids, parentId);
  }

  move(item: TreeItem, destination: string) {
    if (item.kind !== 'folder' && !this.record(item.id)) return false;
    return this.folders.move(item, destination);
  }

  remove(id = this.active) {
    if (id && this.removeBatch([id]) && this.folders.index.parents.has(id)) this.folders.place([id], rootFolder);
  }

  contents(id: string) {
    return folderContents(this.folders.index, id, this.entries());
  }

  unchanged(before: FolderContents<ReplicaRecord<Body>>) {
    return unchanged(before, this.contents(before.folder.id), this.sameTarget);
  }

  folderRemoval(id: string) {
    const snapshot = this.contents(id);
    return snapshot && { title: snapshot.folder.title, remove: () => this.removeFolder(snapshot),
      message: this.format.kind === 'notes'
        ? t(this.signedIn ? 'client.notes.deleteSyncedContents' : 'client.notes.deleteContents') : undefined };
  }

  removeFolder(contents: FolderContents<ReplicaRecord<Body>>) {
    this.folders.refreshLocal();
    if (!this.unchanged(contents)) return this.notify('folderChanged');
    if (this.removeBatch([...contents.files.keys()])) this.folders.remove(contents.ids);
  }

  protected removeBatch(ids: string[]) {
    const changes: ReplicaRecord<Body>[] = [];
    for (const id of ids) {
      const row = this.record(id);
      if (!row) return false;
      const revision = currentCopy(row)?.revision ?? row.remote?.revision ?? 0;
      if (row.remote && revision < row.remote.revision) { this.notify('changed'); return false; }
      const draft = { ...this.format.empty, title: '', salt: '', deleted: true, revision, modified: Date.now() };
      changes.push({ ...row, draft });
    }
    if (this.active && ids.includes(this.active)) this.leave();
    if (changes.length) {
      void this.save(changes);
      void this.refresh();
    }
    return true;
  }

  private remember(id?: string) {
    this.activeId = id;
    this.selection?.save(id);
  }

  private select(id?: string) {
    this.transfer?.abort();
    this.transfer = undefined;
    this.remember(id);
    this.notice = undefined;
    this.editorKey++;
  }

  leave() {
    this.select();
    this.emit();
  }

  async open(id: string) {
    const row = this.record(id);
    if (!row) return;
    this.select(id);
    this.emit();
    if (!row.remote || row.draft || row.outgoing || row.copy?.revision === row.remote.revision) return;
    await this.latest();
  }

  async latest() {
    const row = this.selected;
    if (this.transfer) return;
    if (!row?.remote || row.draft || row.outgoing) {
      if (row && !currentCopy(row)) this.notify('missing');
      return;
    }
    const abort = new AbortController();
    this.transfer = abort;
    this.notify();
    try {
      await this.download(row.remote, abort.signal);
    } finally {
      if (this.transfer === abort) this.transfer = undefined;
      this.emit();
    }
  }

  private async download(entry: ReplicaEntry, signal: AbortSignal) {
    // A foreground refresh may advance the directory during a long read. Follow a
    // changed version once, but never overwrite local edits or loop on a busy peer.
    for (let attempt = 0; attempt < 2; attempt++) {
      const copy = await receiveReplica(entry, this.options, signal, this.format).catch(() => undefined);
      const row = this.selected;
      if (signal.aborted || row?.id !== entry.id || !row.remote || row.draft || row.outgoing) return;
      if (row.remote.versionKey !== entry.versionKey) {
        entry = row.remote;
        continue;
      }
      if (!copy) break;
      const { revision, title, modified } = row.remote;
      this.editorKey++;
      await this.save([{ ...row, copy: { ...copy, revision, title, modified } }]);
      return;
    }
    this.notify('missing');
  }

  private adopt(row: ReplicaRecord<Body>, entry: ReplicaEntry, batch?: ReplicaRecord<Body>[]) {
    const { rows, notice } = reconcile(row, entry, this.options.newId, this.format);
    if (!rows.length) return;
    if (notice) this.notice = notice;
    if (this.active === entry.id) {
      if (notice === 'conflict') this.remember(rows[0].id);
      else if (entry.deleted) this.leave();
    }
    if (batch) batch.push(...rows);
    else void this.save(rows);
    if (notice === 'conflict') this.schedule();
  }

  private async publish(row: ReplicaRecord<Body>, generation: number) {
    let outgoing = row.outgoing;
    if (!outgoing) {
      if (!row.draft || !fitsTransfer(row.draft, this.format)) return;
      const change = publishedFields(row.draft, this.format);
      if (row.remote && matchesEntry(change, row.remote)) {
        // Trimming a title can yield the existing version. No write or new revision is necessary.
        await this.save([{ ...row, draft: undefined }]);
        return;
      }
      outgoing = { copy: row.draft, change };
      await this.save([{ ...row, outgoing, draft: undefined }]);
    }
    if (this.closed || this.generation !== generation || this.unsaved.has(row.id)) return;
    if (this.rows.get(row.id)?.outgoing !== outgoing) return;
    const { revision, title, versionKey, deleted } = outgoing.change;
    const change = { revision, title, versionKey, deleted };
    const result = await this.options.directory!.put(row.id, change);
    if (this.generation !== generation) return;
    const entry = parseReply(result, row.id, change);
    const current = this.rows.get(row.id)!;
    this.adopt(current, entry);
    if (this.rows.get(row.id)?.draft) this.schedule();
  }

  private async sync(generation: number) {
    await this.load();
    if (!this.loaded || this.closed || this.generation !== generation) return;
    await this.writes;
    if (this.storageError && this.unsaved.size) {
      await this.save([...this.unsaved].map(id => this.rows.get(id)!));
    }
    const { directory } = this.options;
    if (this.closed || generation !== this.generation || !directory || this.storageError) return;
    const listing = await directory.list();
    const entries = parseDirectory(listing);
    if (this.generation !== generation) return;
    this.offline = false;
    const batch: ReplicaRecord<Body>[] = [];
    for (const entry of entries) {
      const row = this.rows.get(entry.id);
      if (!entry.deleted || row) this.adopt(row ?? { id: entry.id }, entry, batch);
    }
    if (batch.length) await this.save(batch);
    else await this.writes;
    for (const id of [...this.rows.keys()]) {
      if (this.closed || generation !== this.generation || this.storageError) return;
      const row = this.rows.get(id)!;
      if (row.draft || row.outgoing) await this.publish(row, generation);
    }
    await this.writes;
    const current = () => !this.closed && generation === this.generation && !this.storageError;
    if (current()) await this.folders.sync(listing, current);
  }

  refresh() {
    clearTimeout(this.scheduled);
    if (this.flight) { this.queued = true; return this.flight; }
    this.flight = this.sync(this.generation).catch(() => { this.offline = true; }).finally(() => {
      this.flight = undefined;
      this.emit();
      if (this.queued && !this.closed) { this.queued = false; void this.refresh(); }
    });
    this.emit();
    return this.flight;
  }
}
