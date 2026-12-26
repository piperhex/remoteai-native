import { interpolate } from '@remoteai/i18n';
import { fromByteArray } from 'base64-js';
import { MIND_MAP_FIELDS } from '../chat/mindMapLimits';
import type { MapController } from './controller';
import { fileBytes, type ExportFile, type SendEditor } from './editorFiles';
import { exportErrorKey, type MapDownloadReader } from './exportDownloads';
import { validMapName, type MapLibrary } from './library';
import { mapFiles, topics } from './model';
import { bookForFile, checkMapFile, exportRmind, importRmind, mapFileLimit, mapFilePattern, maxRmindBytes,
  storeOriginals, type MapArchive } from './rmind';
import { encodeBook } from './workbook';

type Message = Record<string, unknown>;
export interface MapSidebarHost {
  attach(files?: MapFileSession): void;
  hint(key: string): void;
  busy(value: boolean): void;
}

export interface FileHost {
  sidebar?: MapSidebarHost;
  library: MapLibrary;
  controller?: MapController;
  send: SendEditor;
  text(key: string): string;
  pick(): Promise<ExportFile | undefined>;
  download(file: ExportFile): Promise<void>;
  readDrop?(file: unknown): Promise<ExportFile>;
  nativeDrop?: boolean;
}

const invalid = () => new Error('client.mindMap.importFailed');
const errors = ['mapFileType', 'mapFileTooLarge', 'rmindVersion', 'unsavedMap', 'missingOriginals', 'fileError'];

export function availableName(host: Pick<FileHost, 'text' | 'library'>, name: string) {
  const base = validMapName(name) ? name : host.text('client.mindMap.defaultFile');
  const used = new Set(host.library.entries.map(entry =>
    host.library.displayName(entry) || host.text('client.mindMap.title')));
  const pattern = host.text('client.mindMap.sheetNumber');
  if (!used.has(base)) return base;
  const stem = base.slice(0, 120).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
  for (let n = 2; n <= used.size + 2; n++) {
    const result = interpolate(pattern, { name: stem, n });
    if (validMapName(result) && !used.has(result)) return result;
  }
  throw invalid();
}

/** One exchange per visible library or editor. Never accept a decoded document without a matching request. */
export class MapFileSession {
  private abort = new AbortController();
  private busy = false;
  private finishing?: Promise<void>;
  private detachEditor?: () => void;
  private counter = 0;
  private pending?: { token: number; reply(message?: Message): void };

  constructor(private host: FileHost) {}

  get settings() { return { nativeDrop: !!this.host.nativeDrop, maxRmindBytes }; }
  private get current() {
    return !this.abort.signal.aborted && this.host.library.current() === this.host.controller;
  }

  close() {
    this.detachEditor?.();
    this.host.sidebar?.attach();
    this.host.sidebar?.busy(false);
    this.abort.abort();
    this.pending?.reply();
  }

  private hint(key: string) {
    if (!this.current) return;
    if (!this.host.controller && this.host.sidebar) this.host.sidebar.hint(key);
    else this.host.send({ type: 'hint', key });
  }

  private request(message: Message, timeout?: number) {
    const token = ++this.counter;
    return new Promise<Message>((resolve, reject) => {
      const timer = timeout ? setTimeout(() => reply(), timeout) : undefined;
      const reply = (answer?: Message) => {
        clearTimeout(timer);
        this.pending = undefined;
        if (answer) resolve(answer);
        else reject(invalid());
      };
      this.pending = { token, reply };
      this.host.send({ ...message, token });
    });
  }

  /** The editor posts any inline edit before its acknowledgement, even after the sidebar took focus. */
  finishEditing(): Promise<void> {
    if (!this.host.controller || !this.host.sidebar) return Promise.resolve();
    if (this.finishing) return this.finishing;
    if (!this.current || this.pending) return Promise.reject(invalid());
    this.finishing = this.request({ type: 'finishEditing' }, 5000).then(reply => {
      if (!this.current || reply.accept !== true) throw new Error('client.mindMap.unsavedMap');
      this.host.library.ensureSaved();
    }).finally(() => { this.finishing = undefined; });
    return this.finishing;
  }

  private async decode(file: ExportFile): Promise<MapArchive> {
    const { name, bytes } = file;
    checkMapFile(name, bytes.length);
    if (/\.rmind$/i.test(name)) return importRmind(bytes);
    // Xmind parsing stays inside the offline editor, including on devices without a DOM in the host.
    const result = await this.request({ type: 'readXmind', data: fromByteArray(bytes),
      nodeLimit: MIND_MAP_FIELDS.mindMapNodeLimit.max }, 30_000);
    if (typeof result.active !== 'string') throw invalid();
    const tree = encodeBook(result, result.active);
    if (mapFiles(tree).size) throw invalid();
    const title = name.replace(mapFilePattern, '').trim().slice(0, 128).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
    return { name: title, active: result.active, tree, assets: new Map() };
  }

  private async readDrop(message: Message) {
    if (this.host.readDrop) return this.host.readDrop(message.file);
    if (typeof message.name !== 'string') throw invalid();
    return { name: message.name, mime: '', bytes: fileBytes(message.data, mapFileLimit(message.name)) };
  }

  private async append(archive: MapArchive, controller: MapController) {
    const { sheets } = bookForFile(archive.tree);
    const snapshot = controller.tree;
    const count = (tree: typeof snapshot) => bookForFile(tree).sheets
      .reduce((total, sheet) => total + topics(sheet.root).length, 0);
    if (count(snapshot) + count(archive.tree) > controller.limits.mindMapNodeLimit) {
      throw new Error('client.mindMap.mapFileTooLarge');
    }
    const result = await this.request({ type: 'previewSheets', sheets: sheets.map(({ name, layout }) =>
      ({ name, layout })) });
    if (result.accept !== true || !this.current) return;
    await storeOriginals(archive, this.host.library.options.assets, this.abort.signal);
    if (!this.current) return;
    if (snapshot !== controller.tree || controller.state.status === 'saveError') throw invalid();
    this.host.send({ type: 'appendSheets', sheets, active: archive.active });
  }

  private async load(message: Message, read?: MapDownloadReader, parentId?: string) {
    const { controller, library } = this.host;
    if (controller?.state.status === 'saveError') throw new Error('client.mindMap.unsavedMap');
    const file = read ? await read(this.abort.signal)
      : message.type === 'dropMap' ? await this.readDrop(message) : await this.host.pick();
    if (!file || !this.current) return;
    const archive = await this.decode(file);
    if (!this.current) return;
    if (controller && message.type === 'importXmind') return this.append(archive, controller);
    await storeOriginals(archive, library.options.assets, this.abort.signal);
    if (!this.current) return;
    if (controller) await this.finishEditing();
    const name = availableName(this.host, archive.name);
    try { library.importFile(name, archive.tree, archive.active, { previous: controller, parentId }); }
    catch (error) {
      if (controller?.state.status === 'saveError') throw error;
      throw new Error('client.mindMap.fileError');
    }
  }

  private async save(id?: string) {
    const { library, controller, download, text } = this.host;
    const source = id ? library.entries.find(item => item.file.id === id) : controller;
    if (!source?.file.stored) throw invalid();
    if (controller && source === controller && id) await this.finishEditing();
    this.hint('exportingMap');
    const fallback = library.displayName(source);
    const file = await exportRmind(source, validMapName(fallback) ? fallback : text('client.mindMap.defaultFile'),
      this.abort.signal);
    if (!this.current) return;
    await download(file);
    this.hint('exported');
  }

  closeFile() {
    if (!this.current || !this.host.controller || this.busy || this.pending) return;
    this.host.send({ type: 'closeFile' });
  }

  importFile(parentId?: string) {
    return this.run({ type: 'importMap' }, undefined, parentId);
  }

  dropFile(file: unknown, parentId?: string) {
    return this.run({ type: 'dropMap', file }, undefined, parentId);
  }

  exportFile(id: string) {
    return this.run({ type: 'exportRmind', id });
  }

  private async run(message: Message, read?: MapDownloadReader, parentId?: string) {
    if (this.busy || this.pending || !this.current) return;
    const exporting = message.type === 'exportRmind';
    this.busy = true;
    this.host.sidebar?.busy(true);
    try {
      if (exporting) await this.save(typeof message.id === 'string' ? message.id : undefined);
      else await this.load(message, read, parentId);
    } catch (error) {
      const key = errors.find(name => error instanceof Error && error.message === 'client.mindMap.' + name);
      this.hint(key ?? (exporting ? exportErrorKey(error) : 'importFailed'));
    } finally {
      this.busy = false;
      if (!this.abort.signal.aborted) this.host.sidebar?.busy(false);
    }
  }

  receive(data: unknown) {
    if (!data || typeof data !== 'object' || !('type' in data) || !this.current) return false;
    const message = data as Message;
    if (message.type === 'ready') {
      if (this.host.controller && !this.detachEditor) {
        this.detachEditor = this.host.library.bindEditor(this.host.controller, () => this.finishEditing());
      }
      this.host.sidebar?.attach(this);
      const read = this.host.library.takeDownload();
      if (read) void this.run({ type: 'importMap' }, read);
      return false;
    }
    if (message.type === 'mapFileReply') {
      if (this.pending && this.pending.token === message.token) this.pending.reply(message);
      return true;
    }
    if (typeof message.type !== 'string' ||
      !['importMap', 'dropMap', 'importXmind', 'exportRmind'].includes(message.type)) return false;
    // The canvas may export only its own file. Other IDs are accepted exclusively from the host list.
    if (message.type === 'exportRmind' && this.host.controller) void this.run({ type: message.type });
    else void this.run(message);
    return true;
  }
}
