import { MapController, legacyFile, workbookKey, type MapOptions } from './controller';
import type { MapTopic, MapUpdate } from './model';
import { MapCovers } from './mapCovers';
import { MapDownloads } from './mapDownloads';
import type { MapDownloadReader } from './exportDownloads';

interface StorageOptions extends MapOptions {
  keys(): string[];
  remove(key: string): void;
  newId(): string;
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
interface RemoteFile { revision: number; name: string; modified: number }
const invalid = () => new Error('client.mindMap.invalid');
export const catalogPath = '/api/v1/mind-maps';

function remoteIndex(value: unknown) {
  if (!value || typeof value !== 'object' || !('files' in value) || !Array.isArray(value.files)) throw invalid();
  const index = new Map<string, RemoteFile>();
  for (const file of value.files) {
    if (!file || typeof file.id !== 'string' || (file.id !== legacyFile && !uuid.test(file.id)) ||
        !Number.isSafeInteger(file.revision) || file.revision < 1 || index.has(file.id)) throw invalid();
    index.set(file.id, { revision: file.revision, name: validMapName(file.name) ? file.name : '',
      modified: Number.isSafeInteger(file.modified) ? file.modified : 0 });
  }
  return index;
}

export function validMapName(name: unknown): name is string {
  return typeof name === 'string' && !!name.trim() && name.trim() === name && name.length <= 128 &&
    !/[\x00-\x1f\x7f-\x9f]/.test(name);
}

/** One library per account and app session. Never persist the file currently being edited. */
export class MapLibrary {
  private files = new Map<string, MapController>();
  private remote = new Map<string, RemoteFile>();
  private downloads = new MapDownloads();
  private active?: MapController;
  private pendingDownload?: MapDownloadReader;
  private listeners = new Set<() => void>();
  private flight?: Promise<void>;
  private checking?: Promise<Map<string, RemoteFile>>;
  private mode: 'unknown' | 'legacy' | 'files' = 'unknown';
  private loaded = false;
  private failed = false;
  private storageError = false;
  readonly covers = new MapCovers();
  lastFile?: string;

  constructor(readonly options: StorageOptions) {}

  current = () => this.active;
  // The editor must be ready before it can decode an Xmind archive. Only this account's next
  // editor session may consume the requested file, and only once, even if the frame reloads.
  openDownload(read: MapDownloadReader) { this.pendingDownload = read; }
  takeDownload() {
    const read = this.pendingDownload;
    this.pendingDownload = undefined;
    return read;
  }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private emit = () => this.listeners.forEach(fn => fn());

  get status() {
    if (this.storageError) return 'storage';
    if (this.flight) return 'syncing';
    if (this.failed) return 'offlineFiles';
    return '';
  }

  private record(id: string) {
    const stored = this.files.get(id);
    if (stored) return stored;
    const exchange = this.options.exchange ? (update: MapUpdate) => this.exchange(id, update) : undefined;
    const controller = new MapController({ ...this.options, fileId: id, exchange });
    this.files.set(id, controller);
    controller.subscribe(() => this.changed(id, controller));
    return controller;
  }

  private changed(id: string, controller: MapController) {
    if (controller.file.deleted && !controller.state.conflict) {
      if (this.active === controller) this.active = undefined;
      if (!controller.file.dirty) {
        try {
          if (controller.file.stored) this.options.remove(workbookKey(this.options.scope, id));
          this.files.delete(id);
          this.remote.delete(id);
        } catch { this.storageError = true; }
      }
    }
    this.emit();
  }

  private async exchange(id: string, input: MapUpdate) {
    const { exchange } = this.options;
    if (!exchange) throw invalid();
    if (this.mode === 'files') return exchange({ ...input, fileId: id });
    // A file may be opened from disk while offline. Retry discovery on reconnect, including manual sync.
    if (id !== legacyFile || input.deleted || (!this.flight && this.mode === 'unknown')) {
      const index = await this.checkIndex().catch(() => undefined);
      if (index) return exchange({ ...input, fileId: id });
    }
    // Never submit a second document or deletion to a single-workbook server.
    if (id !== legacyFile || input.deleted) throw new Error('client.mindMap.pending');
    const { name: _name, ...legacy } = input;
    return exchange(legacy);
  }

  private readFiles() {
    if (this.loaded) return;
    const prefix = workbookKey(this.options.scope, '');
    const original = workbookKey(this.options.scope);
    try {
      for (const key of this.options.keys()) {
        if (key !== original && !key.startsWith(prefix)) continue;
        const id = key === original ? legacyFile : key.slice(prefix.length);
        if (id !== legacyFile && !uuid.test(id)) continue;
        const controller = this.record(id);
        if (!controller.file.stored) this.storageError = true;
      }
      this.loaded = true;
    } catch { this.storageError = true; }
  }

  get entries() {
    return Array.from(this.files.values()).filter(controller => {
      const { stored, deleted, id } = controller.file;
      return (stored || this.remote.has(id!)) && (!deleted || controller.state.conflict);
    }).sort((a, b) => this.modified(b) - this.modified(a) || a.file.id!.localeCompare(b.file.id!));
  }

  private modified(controller: MapController) {
    return controller.file.modified ?? this.remote.get(controller.file.id!)?.modified ?? 0;
  }

  remoteName(id: string) { return this.remote.get(id)?.name; }

  displayName(controller: MapController) {
    const { stored, name, id } = controller.file;
    if (!stored) return this.remoteName(id!) || '';
    const sheet = controller.coverSheet;
    const title = (sheet?.root ?? controller.tree).topic.slice(0, 60);
    return name || sheet?.name || (title !== controller.options.root ? title : '');
  }

  // Only visible cards need their remote documents. A click takes priority over queued previews.
  async prepare(id: string, opening = false) {
    const file = this.files.get(id);
    if (!file) throw invalid();
    if (file.file.stored) return file;
    if (!this.remote.has(id) || !opening && file.state.status === 'pending') throw invalid();
    await this.downloads.fetch(file, opening);
    if (!file.file.stored || file.file.deleted) throw invalid();
    return file;
  }

  private checkIndex() {
    if (!this.checking) {
      this.checking = this.probe().finally(() => { this.checking = undefined; });
    }
    return this.checking;
  }

  private async probe() {
    const index = remoteIndex(await this.options.listFiles?.());
    this.mode = 'files';
    return index;
  }

  private async fetchIndex() {
    try {
      return await this.checkIndex();
    } catch {
      if (this.mode === 'files') throw invalid();
      const primary = this.record(legacyFile);
      await primary.sync(false);
      if (primary.state.status === 'pending') throw invalid();
      this.mode = 'legacy';
    }
  }

  private async reconcile() {
    const index = await this.fetchIndex();
    if (!index) return;
    this.remote = index;
    for (const id of index.keys()) this.record(id);
    await Promise.all(Array.from(this.files, ([id, file]) => this.updateFile(id, file)));
  }

  private async updateFile(id: string, file: MapController) {
    if (this.active === file || file.state.conflict) return;
    const remote = this.remote.get(id);
    const { dirty, revision, stored, name } = file.file;
    if (!stored && (!remote || id !== legacyFile && file.state.status !== 'pending')) return;
    if (!dirty && revision === (remote?.revision ?? 0)) {
      // Older servers could save the original tree but had no field for its local file name.
      if (id !== legacyFile || remote?.name || !validMapName(name)) return;
      await file.changeFile(name);
    } else {
      await this.downloads.fetch(file);
    }
    if (file.state.status === 'pending') this.failed = true;
  }

  refresh() {
    this.readFiles();
    if (!this.options.exchange || this.flight) return this.flight;
    this.failed = false;
    this.flight = this.reconcile().catch(() => { this.failed = true; }).finally(() => {
      this.flight = undefined;
      this.emit();
    });
    this.emit();
    return this.flight;
  }

  open(id: string) {
    const file = this.files.get(id);
    if (!file?.file.stored || file.file.deleted && !file.state.conflict || this.active) throw invalid();
    this.active = file;
    this.lastFile = id;
    this.emit();
  }

  create(name: string, from?: string) {
    if (this.active || !validMapName(name)) throw invalid();
    const source = from ? this.files.get(from) : undefined;
    if (from && !source?.file.stored) throw invalid();
    this.createAndOpen(name, source?.tree, source?.file.active);
  }

  importFile(name: string, tree: MapTopic, active: string, previous?: MapController) {
    if (this.active !== previous || !validMapName(name)) throw invalid();
    if (previous?.state.status === 'saveError') throw new Error('client.mindMap.unsavedMap');
    this.createAndOpen(name, tree, active);
  }

  private createAndOpen(name: string, tree?: MapTopic, active?: string) {
    const original = this.files.get(legacyFile);
    const legacy = this.mode === 'legacy' && !original?.file.stored && !this.storageError;
    const id = legacy ? legacyFile : this.options.newId();
    if (!legacy && (!uuid.test(id) || this.files.has(id))) throw invalid();
    const file = this.record(id);
    try {
      file.createFile(name, tree, !legacy || !!tree, active);
    } catch (error) {
      if (!legacy && !file.file.stored) this.files.delete(id);
      throw error;
    }
    // Switch only after the new file, including its active sheet, reached persistent storage.
    this.active = undefined;
    this.open(id);
  }

  change(id: string, name?: string) {
    const file = this.files.get(id);
    if (!file || this.active || (name !== undefined && !validMapName(name))) throw invalid();
    void file.changeFile(name);
    if (!this.options.exchange) this.changed(id, file);
    else this.emit();
  }

  back(cover?: unknown) {
    const file = this.active;
    if (!file) return;
    if (cover) this.covers.store(file, cover);
    this.active = undefined;
    this.emit();
  }
}
