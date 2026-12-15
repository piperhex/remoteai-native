import { cleanTitle, currentCopy, currentNote, parseDirectory, parseReply,
  type NoteCopy, type NoteEntry, type NoteOptions, type NoteRecord } from './model';
import { bindNotes, fitsTransfer, receiveNote } from './transfer';
import { matchesEntry, noteTitle, publishedFields, reconcile, reconcileTab } from './reconcile';

const publishDelay = 950;
export type NoteNotice = 'conflict' | 'changed' | 'missing' | 'invalid' | 'copied' | 'copyFailed';

export class NoteLibrary {
  private readonly rows = new Map<string, NoteRecord>();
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
  notice?: NoteNotice;
  active?: string;
  // Increment only for a different document, never when acknowledging an edit.
  editorKey = 0;

  constructor(readonly options: NoteOptions) {}
  snapshot = () => this.tick;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private emit() { this.tick++; this.listeners.forEach(fn => fn()); }
  notify(value?: NoteNotice) { this.notice = value; this.emit(); }
  get signedIn() { return !!this.options.directory; }
  get syncing() { return !!this.flight; }
  get fetching() { return !!this.transfer; }
  get selected() { return this.active ? this.rows.get(this.active) : undefined; }
  get saving() { return this.unsaved.size > 0; }

  connect() {
    this.closed = false;
    const detach = bindNotes(this.options);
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
      const note = currentNote(row);
      if (!note || note.deleted) return false;
      return !text || noteTitle(note.title).toLowerCase().includes(text)
        || currentCopy(row)?.markdown.toLowerCase().includes(text);
    }).sort((a, b) => currentNote(b)!.modified - currentNote(a)!.modified || a.id.localeCompare(b.id));
  }

  load() {
    if (!this.loading) {
      this.loading = this.options.store.list().then(rows => {
        for (const row of rows) this.rows.set(row.id, row);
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

  private save(records: NoteRecord[]) {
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

  private mergeTab(disk: NoteRecord) {
    const row = this.rows.get(disk.id)!;
    const { rows, notice } = reconcileTab(row, disk, this.options.newId);
    this.rows.set(disk.id, disk);
    this.unsaved.delete(disk.id);
    if (this.active === disk.id) {
      if (notice === 'conflict' && (row.draft || row.outgoing)) this.active = rows[0].id;
      else if (currentNote(disk)?.deleted) this.leave();
      else if (currentCopy(row)?.salt !== currentCopy(disk)?.salt) this.editorKey++;
    }
    if (notice) this.notice = notice;
    const changes = rows.filter(value => value !== disk);
    if (changes.length) void this.save(changes);
    if (notice === 'conflict') this.schedule();
  }

  private schedule() {
    if (!this.signedIn || this.closed) return;
    clearTimeout(this.scheduled);
    this.scheduled = setTimeout(() => void this.refresh(), publishDelay);
  }

  create() {
    if (!this.loaded) return;
    this.leave();
    const { newId } = this.options;
    const id = newId();
    const draft = { title: '', markdown: '', salt: newId(), modified: Date.now(), revision: 0, deleted: false };
    this.active = id;
    void this.save([{ id, draft }]);
    this.schedule();
  }

  edit(change: Partial<Pick<NoteCopy, 'title' | 'markdown'>>) {
    const row = this.selected;
    if (!row) return;
    const copy = currentCopy(row);
    if (!copy || copy.deleted) return;
    const title = change.title === undefined ? copy.title : cleanTitle(change.title);
    const markdown = change.markdown ?? copy.markdown;
    if (title === copy.title && markdown === copy.markdown) return;
    const salt = copy.markdown === markdown ? copy.salt : this.options.newId();
    const draft = { ...copy, title, markdown, salt, modified: Date.now() };
    if (row.remote && copy.revision < row.remote.revision) {
      this.adopt({ ...row, remote: undefined, draft }, row.remote);
    } else void this.save([{ ...row, draft }]);
    this.schedule();
  }

  remove() {
    const row = this.selected;
    if (!row) return;
    const revision = currentCopy(row)?.revision ?? row.remote?.revision ?? 0;
    this.leave();
    if (row.remote && revision < row.remote.revision) { this.notify('changed'); return; }
    const draft: NoteCopy = { title: '', markdown: '', salt: '', deleted: true, revision, modified: Date.now() };
    void this.save([{ ...row, draft }]);
    void this.refresh();
  }

  leave() {
    this.transfer?.abort();
    this.transfer = undefined;
    this.active = undefined;
    this.notice = undefined;
    this.editorKey++;
    this.emit();
  }

  async open(id: string) {
    const row = this.rows.get(id);
    if (!row || currentNote(row)?.deleted) return;
    this.leave();
    this.active = id;
    this.emit();
    if (!row.remote || row.draft || row.outgoing || row.copy?.revision === row.remote.revision) return;
    await this.latest();
  }

  async latest() {
    const row = this.selected;
    if (!row?.remote || row.draft || row.outgoing || this.transfer) {
      if (row && !currentCopy(row)) this.notify('missing');
      return;
    }
    const abort = new AbortController();
    this.transfer = abort;
    this.notify();
    try {
      const copy = await receiveNote(row.remote, this.options, abort.signal);
      if (abort.signal.aborted || this.selected !== row) return;
      this.editorKey++;
      await this.save([{ ...row, copy }]);
    } catch {
      if (!abort.signal.aborted && this.selected === row) this.notify('missing');
    } finally {
      if (this.transfer === abort) this.transfer = undefined;
      this.emit();
    }
  }

  private adopt(row: NoteRecord, entry: NoteEntry, batch?: NoteRecord[]) {
    const { rows, notice } = reconcile(row, entry, this.options.newId);
    if (!rows.length) return;
    if (notice) this.notice = notice;
    if (this.active === entry.id) {
      if (notice === 'conflict') this.active = rows[0].id;
      else if (entry.deleted) this.leave();
    }
    if (batch) batch.push(...rows);
    else void this.save(rows);
    if (notice === 'conflict') this.schedule();
  }

  private async publish(row: NoteRecord, generation: number) {
    let outgoing = row.outgoing;
    if (!outgoing) {
      if (!row.draft || !fitsTransfer(row.draft)) return;
      const change = publishedFields(row.draft);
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
    const entries = parseDirectory(await directory.list());
    if (this.generation !== generation) return;
    this.offline = false;
    const batch: NoteRecord[] = [];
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
