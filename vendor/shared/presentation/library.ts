import { portableFilename } from '../downloads/portableFilename';
import type { DocumentSource, SaveStatus } from '../conversation/discoveryDocument';
import { isPresentation, isPresentationCopy, maxPresentationBytes } from '../file-preview/office/format';
import type { FolderOwner } from '../library/actions';
import { folderContents, unchanged, type FolderContents } from '../library/contents';
import { LibraryFolders, type FolderNotice } from '../library/folders';
import type { FolderPreferences } from '../library/preferences';
import { rootFolder, type TreeItem } from '../library/tree';
import { displayText as t } from '../localization/messages';
import type { PresentationData, PresentationInfo, PresentationStore } from './store';

export interface PresentationLibraryOptions {
  scope: string;
  preferences: FolderPreferences;
  store: PresentationStore;
  randomId(): string;
}

export type PresentationIssue = FolderNotice | 'loadFailed' | 'saveFailed' | 'exportFailed' | 'changed'
  | 'tooLarge' | 'invalid';

/** Preserve the format on rename. Only a successful editor snapshot changes a .ppt into a .pptx. */
export function presentationName(input: string, original = '.pptx') {
  const base = input.trim().replace(/\.pptx?$/i, '').replace(/[\\/]/g, '_').replace(/^[. ]+|[. ]+$/g, '');
  const extension = original.match(/\.pptx?$/i)?.[0] ?? '.pptx';
  return base ? portableFilename(base + extension) : '';
}

const oleHeader = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function validImport(name: string, bytes: Uint8Array) {
  if (!isPresentation(name)) return false;
  return isPresentationCopy(bytes) || (/\.ppt$/i.test(name) && oleHeader.every((value, i) => bytes[i] === value));
}

export class PresentationLibrary implements FolderOwner {
  readonly signedIn = false;
  readonly folders: LibraryFolders;
  rows: PresentationInfo[] = [];
  /** The initial bytes stay stable throughout an editor session. Use read() for the latest saved package. */
  current?: PresentationData;
  editorKey = 0;
  editorDirty = false;
  editorName?: string;

  editorChanged = (dirty: boolean, name?: string) => {
    const display = dirty ? name : undefined;
    if (this.editorDirty === dirty && this.editorName === display) return;
    this.editorDirty = dirty;
    this.editorName = display;
    this.emit();
  };

  private select(data?: PresentationData) {
    this.editorDirty = false;
    this.editorName = undefined;
    this.current = data;
  }
  issue?: PresentationIssue;
  busy = false;
  replacing = false;
  loaded = false;
  private generation = 0;
  private version = 0;
  private listeners = new Set<() => void>();
  private stopWatching?: () => void;

  constructor(private readonly options: PresentationLibraryOptions) {
    const { scope, preferences, randomId } = options;
    this.folders = new LibraryFolders({ scope, preferences, newId: randomId }, {
      changed: () => this.emit(), schedule: () => {}, notify: issue => this.notify(issue),
      clearNotice: issue => { if (this.issue === issue) this.notify(); },
    });
  }

  subscribe = (notify: () => void) => {
    if (!this.listeners.size) this.stopWatching = this.options.store.watch?.(() => void this.refresh());
    this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
      if (!this.listeners.size) this.stopWatching?.();
    };
  };
  snapshot = () => this.version;
  private emit() {
    this.version++;
    for (const notify of this.listeners) notify();
  }

  notify(issue?: PresentationIssue) {
    this.issue = issue;
    this.emit();
  }

  async refresh() {
    const generation = ++this.generation;
    try {
      // A save can finish while the list is loading. Do not roll that save back in the sidebar.
      for (;;) {
        const previous = this.rows;
        const rows = await this.options.store.list();
        if (generation !== this.generation) return;
        if (previous !== this.rows) continue;
        this.rows = rows.sort((a, b) => b.updated - a.updated);
        this.loaded = true;
        if (this.issue === 'loadFailed') this.issue = undefined;
        const open = this.current?.info;
        if (open && this.rows.find(row => row.id === open.id)?.version !== open.version) this.issue = 'changed';
        this.emit();
        return;
      }
    } catch {
      if (generation === this.generation) this.notify('loadFailed');
    }
  }

  private async run<T>(issue: PresentationIssue, fallback: T, action: () => Promise<T>, replacing = false): Promise<T> {
    if (this.busy || !this.loaded) return fallback;
    this.busy = true;
    this.replacing = replacing;
    this.notify();
    try { return await action(); }
    catch { this.issue = issue; return fallback; }
    finally { this.busy = false; this.replacing = false; this.emit(); }
  }

  private async conflict() {
    this.issue = 'changed';
    await this.refresh();
    return false;
  }

  private update(info: PresentationInfo) {
    this.rows = [info, ...this.rows.filter(row => row.id !== info.id)];
  }

  private async fetch(id: string) {
    const data = await this.options.store.read(id);
    if (!data) await this.conflict();
    else if (!this.rows.some(row => row.id === id && row.version === data.info.version)) this.update(data.info);
    return data;
  }

  read(id: string) {
    return this.run('loadFailed', undefined, () => this.fetch(id));
  }

  open(id: string) {
    return this.run('loadFailed', false, async () => {
      if (this.current?.info.id === id) return true;
      const data = await this.fetch(id);
      if (!data) return false;
      this.select(data);
      return true;
    }, true);
  }

  close() {
    if (this.busy) return;
    this.select();
    this.notify();
  }

  create(parentId = rootFolder) {
    const base = t('client.presentations.untitled');
    const names = new Set(this.rows.map(row => row.name));
    let name = base + '.pptx';
    for (let i = 2; names.has(name); i++) name = base + ' (' + i + ').pptx';
    return this.insert(name, null, parentId);
  }

  importFile(name: string, bytes: Uint8Array, parentId = rootFolder) {
    const clean = presentationName(name, name);
    if (bytes.length > maxPresentationBytes) return this.reject('tooLarge');
    if (!clean || !validImport(name, bytes)) return this.reject('invalid');
    return this.insert(clean, bytes, parentId);
  }

  private async reject(issue: PresentationIssue) {
    this.notify(issue);
    return false;
  }

  private insert(name: string, bytes: Uint8Array | null, parentId: string) {
    return this.run('saveFailed', false, async () => {
      const info = { id: this.options.randomId(), name, updated: Date.now(), version: 1, size: bytes?.length ?? 0 };
      if (!await this.options.store.write(info, bytes)) return this.conflict();
      this.select({ info, bytes });
      this.update(info);
      if (parentId) {
        if (this.folders.index.folders.has(parentId)) this.folders.place([info.id], parentId);
        else this.folders.changedElsewhere();
      }
      return true;
    }, true);
  }

  save(bytes: Uint8Array, name?: string) {
    if (!this.current) return Promise.resolve(false);
    if (bytes.length > maxPresentationBytes) return this.reject('tooLarge');
    if (!isPresentationCopy(bytes)) return this.reject('invalid');
    const { info } = this.current;
    return this.edit(info, presentationName(name?.trim() || info.name), bytes);
  }

  async copyForAgent(id: string, signal: AbortSignal, flush?: () => Promise<boolean>) {
    const open = this.current?.info;
    if (!open || open.id !== id || signal.aborted || this.busy) return;
    // A new deck has no stored package yet. Use the same revisioned snapshot as the editor's Save.
    if ((this.editorDirty || !open.size || /\.ppt$/i.test(open.name)) && !await flush?.()) return;
    if (signal.aborted || this.current?.info.id !== id) return;
    const source = this.documentSource(id);
    const copy = await source.read(signal);
    if (!copy || this.current?.info.id !== id) return;
    return { name: this.current.info.name, bytes: copy.bytes, source };
  }

  documentSource(id: string): DocumentSource {
    return { id, read: async signal => {
      if (this.busy || signal.aborted) return;
      const data = await this.options.store.read(id);
      if (!data?.bytes || signal.aborted || this.busy || this.stale(data.info)
        || (this.current?.info.id === id && this.editorDirty) || !isPresentationCopy(data.bytes)) return;
      return { bytes: data.bytes, replace: bytes => this.replaceDocument(data.info, bytes, signal) };
    } };
  }

  private replaceDocument(row: PresentationInfo, bytes: Uint8Array, signal: AbortSignal): Promise<SaveStatus> {
    const open = this.current?.info.id === row.id;
    if (!isPresentationCopy(bytes)) return Promise.resolve('invalid');
    if (signal.aborted || this.stale(row) || (open && this.editorDirty)) return Promise.resolve('changed');
    return this.run<SaveStatus>('saveFailed', 'unavailable', async () => {
      const info = { ...row, version: row.version + 1, size: bytes.length, updated: Date.now() };
      if (!await this.options.store.write(info, bytes)) return 'changed';
      this.update(info);
      if (!open) return 'saved';
      // Never replace an editor that received a late input event while the transaction was pending.
      if (this.editorDirty) { this.issue = 'changed'; return 'changed'; }
      this.select({ info, bytes });
      this.editorKey++;
      return 'saved';
    }, open);
  }

  rename(row: PresentationInfo, name: string) {
    return this.edit(row, presentationName(name, row.name));
  }

  private stale(row: PresentationInfo) {
    const open = this.current?.info;
    return open?.id === row.id && open.version !== row.version;
  }

  private edit(row: PresentationInfo, name: string, bytes?: Uint8Array) {
    return this.run('saveFailed', false, async () => {
      if (!name) return false;
      if (this.stale(row)) return this.conflict();
      if (!bytes && name === row.name) return true;
      const info = { ...row, name, version: row.version + 1, updated: Date.now(), size: bytes?.length ?? row.size };
      if (!await this.options.store.write(info, bytes)) return this.conflict();
      if (this.current?.info.id === row.id) this.current = { info, bytes: this.current.bytes };
      this.update(info);
      return true;
    });
  }

  move(item: TreeItem, to: string) {
    if (this.busy || (item.kind !== 'folder' && !this.rows.some(row => row.id === item.id))) return false;
    return this.folders.move(item, to);
  }

  folderRemoval(id: string) {
    const before = folderContents(this.folders.index, id, this.rows);
    return before && { title: before.folder.title, remove: () => this.removeFolder(before) };
  }

  private removeFolder(before: FolderContents<PresentationInfo>) {
    return this.run('saveFailed', false, async () => {
      this.folders.refreshLocal();
      const now = folderContents(this.folders.index, before.folder.id, this.rows);
      const same = unchanged(before, now, (a, b) => a.version === b.version && !this.stale(a));
      if (!same || !await this.options.store.removeBatch([...before.files.values()])) {
        this.folders.changedElsewhere();
        await this.refresh();
        return false;
      }
      if (this.current && before.files.has(this.current.info.id)) this.select();
      this.rows = this.rows.filter(row => !before.files.has(row.id));
      this.folders.remove(before.ids);
      return true;
    }, !!this.current && before.files.has(this.current.info.id));
  }

  remove(row: PresentationInfo) {
    return this.run('saveFailed', false, async () => {
      if (this.stale(row) || !await this.options.store.removeBatch([row])) return this.conflict();
      if (this.current?.info.id === row.id) this.select();
      this.rows = this.rows.filter(item => item.id !== row.id);
      if (this.folders.index.parents.has(row.id)) this.folders.place([row.id], rootFolder);
      return true;
    }, this.current?.info.id === row.id);
  }
}
