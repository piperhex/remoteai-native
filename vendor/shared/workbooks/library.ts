import { displayText as t } from '../localization/messages';
import { checkFile, exportName, isPackage, workbookName, type PickedWorkbook, type WorkbookFiles,
  type WorkbookInfo, type WorkbookIssue, type WorkbookStore } from './model';
import type { EditorCommand, EditorEvent } from './protocol';
import { FileSession } from './session';

export interface LibraryOptions {
  store: WorkbookStore;
  files: WorkbookFiles;
  randomId(): string;
}

export class WorkbookLibrary {
  private listeners = new Set<() => void>();
  private version = 0;
  private generation = 0;
  private channel?: (command: EditorCommand) => void;
  rows: WorkbookInfo[] = [];
  loaded = false;
  busy = false;
  issue?: WorkbookIssue;
  session?: FileSession;

  constructor(private options: LibraryOptions) {}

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
  get attached() { return !!this.channel; }
  get locked() { return this.busy || !!(this.session && !this.session.ready); }
  notify(issue?: WorkbookIssue) {
    this.issue = issue;
    this.emit();
  }

  async refresh() {
    const version = this.version;
    try {
      const rows = await this.options.store.list();
      if (this.loaded && version !== this.version) return;
      this.rows = rows.sort((a, b) => b.updated - a.updated);
      this.loaded = true;
      if (this.issue === 'loadFailed') this.issue = undefined;
      this.emit();
    } catch { this.notify('loadFailed'); }
  }

  private update = (info: WorkbookInfo) => {
    this.rows = [info, ...this.rows.filter(item => item.id !== info.id)];
    this.emit();
  };

  private async run(failure: WorkbookIssue, operation: () => Promise<void>) {
    if (this.locked || !this.loaded) return;
    this.busy = true;
    this.emit();
    try { await operation(); }
    catch { this.notify(failure); }
    finally { this.busy = false; this.emit(); }
  }

  private fresh(name: string): WorkbookInfo {
    return { id: this.options.randomId(), name, version: 0, updated: Date.now(), sheet: 0 };
  }

  private start(info: WorkbookInfo, bytes?: Uint8Array) {
    const key = String(++this.generation);
    this.session = new FileSession(key, { info, bytes }, {
      store: this.options.store,
      changed: this.update,
      issue: issue => {
        if (issue || this.issue === 'saveFailed' || this.issue === 'blocked') this.notify(issue);
      },
      send: message => this.channel?.(message),
      copy: name => this.fresh(t('client.workbooks.copy', { name })),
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
    this.session.receive(event);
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

  create() {
    return this.run('saveFailed', async () => {
      if (!await this.flush()) return;
      const names = new Set(this.rows.map(row => row.name));
      let number = 1;
      const name = () => t('client.workbooks.untitled', { number });
      while (names.has(name())) number++;
      this.start(this.fresh(name()));
    });
  }

  open(id: string) {
    return this.run('loadFailed', async () => {
      if (id === this.current?.id) return;
      const data = await this.options.store.read(id);
      if (!data) { this.notify('changed'); return this.refresh(); }
      // Finish the read before flushing so any typing during a slow lookup also reaches disk.
      if (await this.flush()) this.start(data.info, data.bytes);
    });
  }

  importFile(pick: () => Promise<PickedWorkbook | undefined> = this.options.files.pick) {
    return this.run('importFailed', async () => {
      const file = await pick();
      if (!file) return;
      const issue = checkFile(file);
      if (issue) return this.notify(issue);
      const bytes = await file.read();
      if (bytes.length !== file.size || !isPackage(bytes)) return this.notify('fileType');
      if (await this.flush()) this.start(this.fresh(workbookName(file.name)), bytes);
    });
  }

  async exportFile(id: string) {
    let managed = false;
    const save = async (name: string, bytes: Uint8Array) => {
      managed = await this.options.files.save(exportName(name), bytes) === undefined;
    };
    await this.run('exportFailed', async () => {
      if (this.session && this.current?.id === id) {
        if (!await this.flush() && this.issue !== 'saveFailed') return;
        if (!this.session.backup) return this.notify('saveFailed');
        return save(this.session.info.name, this.session.backup);
      }
      const data = await this.options.store.read(id);
      if (!data) return this.notify('changed');
      await save(data.info.name, data.bytes);
    });
    return managed;
  }

  rename(row: WorkbookInfo, input: string) {
    return this.run('saveFailed', async () => {
      const name = workbookName(input);
      if (!name || name === row.name) return;
      const current = row.id === this.current?.id;
      if (current && !await this.flush()) return;
      const before = current ? this.session!.info : row;
      const after = { ...before, name, updated: Date.now(), version: before.version + 1 };
      if (!await this.options.store.write(after)) { this.notify('changed'); return this.refresh(); }
      if (current) this.session?.rename(after);
      this.update(after);
    });
  }

  remove(row: WorkbookInfo) {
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
    });
  }
}
