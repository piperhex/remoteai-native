import ReactNativeBlobUtil from 'react-native-blob-util';
import Storage from 'expo-sqlite/kv-store';
import { randomUUID } from 'expo-crypto';
import { isNoteExport, mapExportId, noteExportId, workbookExportId } from '../../vendor/shared/downloads/exportSource';
import { maxWorkbookBytes, workbookMime } from '../../vendor/shared/workbooks/model';
import { portableFilename } from '../../vendor/shared/downloads/portableFilename';
import { transferFileChunks, validateFileInfo } from '../../vendor/shared/remote-chat/fileDownload';
import type { DownloadClient } from '../../vendor/shared/remote-chat/downloads';
import type { DownloadSource, DownloadTask } from './types';
import { browserDownloadTask, transferBrowserDownload, type BrowserDownloadRequest } from './browserDownload';
import { openBrowserExport, type BrowserExportMetadata } from './browserExport';
import { removeDownloadLink, saveDownloadLink } from './downloadLink';
import { DownloadRetry } from '../../vendor/shared/remote-chat/downloadRetry';
import { deviceRetrySettings } from './retrySettings';
import { DeviceNetworkError, downloadRequest } from './networkRetry';

const INDEX = 'lounge-downloads:v1';
const MAX_TASKS = 500;
const MAX_ACTIVE = 2;
const DIRECTORY = `${ReactNativeBlobUtil.fs.dirs.DocumentDir}/lounge-downloads`;
const BROWSER_DIRECTORY = `${ReactNativeBlobUtil.fs.dirs.DocumentDir}/browser-downloads`;
const { fs } = ReactNativeBlobUtil;
interface Connection { ready: boolean; client: DownloadClient }
type MailDownloadRequest = Pick<DownloadTask, 'mail' | 'source' | 'name' | 'mimeType' | 'size'>;

function mailKey(task: MailDownloadRequest) {
  const part = task.mail;
  return part && JSON.stringify([task.source.owner, part.owner, part.accountId, part.folderId, part.messageId, part.partId]);
}

/** Website downloads and iOS attachments are stored on the device and use the same queue. */
export class DeviceDownloads {
  private tasks: DownloadTask[] = [];
  private initialized?: Promise<void>;
  private writes = Promise.resolve();
  private connections = new Map<string, Connection>();
  private flights = new Map<string, { abort: AbortController; done: Promise<void> }>();
  private pending = new Set<string>();
  private enqueuingMail = new Map<string, Promise<string>>();
  private retries = new DownloadRetry();
  private retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  constructor(private readonly changed: (tasks: DownloadTask[]) => void) {}
  initialize = () => this.initialized ??= (async () => {
    if (!await fs.exists(DIRECTORY)) await fs.mkdir(DIRECTORY);
    if (!await fs.exists(BROWSER_DIRECTORY)) await fs.mkdir(BROWSER_DIRECTORY);
    const json = await Storage.getItem(INDEX);
    this.tasks = json ? (JSON.parse(json) as DownloadTask[]).map(task => ({ ...task,
      status: task.status === 'completed' ? 'completed' : 'paused', bytesPerSecond: undefined })) : [];
    this.changed(this.tasks);
  })().catch(error => { this.initialized = undefined; throw error; });
  private persist() {
    const json = JSON.stringify(this.tasks);
    const write = this.writes.then(() => Storage.setItem(INDEX, json));
    this.writes = write.catch(() => {}); // Each operation handles its own persistence error.
    this.changed([...this.tasks]); return write;
  }
  bind(owner: string, connection?: Connection) {
    if (connection) this.connections.set(owner, connection); else this.connections.delete(owner);
    if (!connection?.ready) this.tasks.filter(task => !task.website && !task.mail && task.source.owner === owner)
      .forEach(task => {
        this.flights.get(task.id)?.abort.abort();
        if (this.retryTimers.has(task.id)) void this.pause(task.id)
          .catch(() => console.warn('Could not checkpoint disconnected downloads.'));
      });
    this.schedule();
  }
  async enqueue(source: DownloadSource) {
    await this.initialize();
    const existing = this.tasks.find(task => task.source.owner === source.owner
      && task.source.attachment?.id === source.attachment?.id && task.status !== 'completed');
    if (existing) { await this.resume(existing.id); return existing.id; }
    if (!source.attachment || this.tasks.length >= MAX_TASKS) throw new Error('client.lounge.downloadFailed');
    const task: DownloadTask = { id: randomUUID(), source, name: source.path, status: 'queued',
      received: 0, size: 0, createdAt: Date.now(), message: '' };
    return this.add(task);
  }
  async enqueueBrowser(owner: string, request: BrowserDownloadRequest) {
    await this.initialize();
    if (this.tasks.length >= MAX_TASKS) throw new Error('client.mobile.downloadFailedTryAgainLater');
    return this.add(browserDownloadTask(owner, randomUUID(), request));
  }
  enqueueMail(request: MailDownloadRequest) {
    const key = mailKey(request);
    if (!key) return Promise.reject(new Error('client.mail.attachmentDownloadFailed'));
    const current = this.enqueuingMail.get(key);
    if (current) return current;
    const pending = this.queueMail(request, key).finally(() => this.enqueuingMail.delete(key));
    this.enqueuingMail.set(key, pending);
    return pending;
  }
  private async queueMail(request: MailDownloadRequest, key: string) {
    await this.initialize();
    (await import('./mailOwner')).assertMailDownloadAccess(request);
    const existing = this.tasks.find(task => task.status !== 'completed' && mailKey(task) === key);
    if (existing) {
      if (existing.status === 'paused' || existing.status === 'failed') await this.resume(existing.id);
      return existing.id;
    }
    if (this.tasks.length >= MAX_TASKS) throw new Error('client.mail.attachmentDownloadFailed');
    return this.add({ ...request, id: randomUUID(), status: 'queued', received: 0, createdAt: Date.now(), message: '' });
  }
  async beginBrowserExport(owner: string, metadata: BrowserExportMetadata) {
    await this.initialize();
    const id = randomUUID();
    const task = browserDownloadTask(owner, id, {
      downloadUrl: metadata.pageUrl, downloadName: metadata.name, mimeType: metadata.mimeType,
    });
    return openBrowserExport({ task, size: metadata.size, directory: `${BROWSER_DIRECTORY}/${id}`,
      publish: task => this.add(task, metadata.downloadUrl) });
  }
  async addExport(source: DownloadSource, token: string, size: number, mimeType: string) {
    await this.initialize();
    const note = isNoteExport(source) && mimeType === 'text/markdown';
    const archive = source.deviceId === noteExportId && source.path.endsWith('.zip') && mimeType === 'application/zip';
    const map = source.deviceId === mapExportId && /\.(rmind|xmind|md|png)$/.test(source.path);
    const workbook = source.deviceId === workbookExportId && source.path.endsWith('.xlsx')
      && mimeType === workbookMime && size <= maxWorkbookBytes;
    const failure = workbook ? 'client.workbooks.exportFailed'
      : (note || archive) ? 'client.notes.exportFailed' : 'client.mindMap.fileError';
    if (!/^[a-f\d-]{36}$/i.test(token) || !source.owner || source.scope !== 'computer' || source.preview
      || (!note && !archive && !map && !workbook) || portableFilename(source.path) !== source.path
      || !Number.isSafeInteger(size) || size < (note ? 0 : 1)) throw new Error(failure);
    const partial = `${fs.dirs.CacheDir}/managed-export-${token}`;
    if (Number((await fs.stat(partial)).size) !== size) throw new Error(failure);
    const id = randomUUID(), directory = `${DIRECTORY}/${id}`, destination = `${directory}/${source.path}`;
    const createdAt = Date.now();
    await fs.mkdir(directory);
    try {
      await fs.mv(partial, destination);
      if (this.tasks.length >= MAX_TASKS) throw new Error('client.downloads.browser.limit');
      await this.add({ id, source, name: source.path, status: 'completed', size, received: size, mimeType,
        createdAt, completedAt: Date.now(), message: '',
        uri: 'file://' + encodeURI(destination).replace(/#/g, '%23') });
    } catch (error) {
      await fs.unlink(directory);
      throw error;
    }
    return destination;
  }
  private async add(task: DownloadTask, downloadUrl?: string) {
    if (downloadUrl) await saveDownloadLink(task, downloadUrl);
    this.pending.add(task.id);
    this.tasks.push(task);
    try { await this.persist(); }
    catch (error) {
      this.tasks = this.tasks.filter(item => item !== task);
      this.changed([...this.tasks]);
      await removeDownloadLink(task);
      throw error;
    } finally { this.pending.delete(task.id); }
    this.schedule();
    return task.id;
  }
  async pause(id: string) {
    this.clearRetry(id);
    const task = this.tasks.find(item => item.id === id);
    const queued = task?.status === 'queued';
    if (task && queued) { task.status = 'paused'; task.message = ''; }
    const flight = this.flights.get(id);
    if (flight) { flight.abort.abort(); await flight.done; }
    if (queued) await this.persist();
  }
  async resume(id: string) {
    const task = this.tasks.find(item => item.id === id);
    if (!task || this.flights.has(id) || task.status === 'completed') return;
    if (task.mail) (await import('./mailOwner')).assertMailDownloadAccess(task);
    this.clearRetry(id);
    task.status = 'queued'; task.message = ''; await this.persist(); this.schedule();
  }
  async remove(id: string) {
    await this.pause(id);
    const task = this.tasks.find(item => item.id === id);
    if (!task || !/^[a-f\d-]{36}$/i.test(id)) return;
    if (task.mail) (await import('./mailOwner')).assertMailDownloadAccess(task);
    const directory = `${task.website || task.mail ? BROWSER_DIRECTORY : DIRECTORY}/${id}`;
    await removeDownloadLink(task);
    if (await fs.exists(directory)) await fs.unlink(directory);
    this.tasks = this.tasks.filter(item => item.id !== id); await this.persist();
  }
  private schedule() {
    for (const task of this.tasks) {
      if (this.flights.size >= MAX_ACTIVE) return;
      const connection = this.connections.get(task.source.owner);
      if ((!task.website && !task.mail && !connection?.ready) || task.status !== 'queued'
        || this.flights.has(task.id) || this.pending.has(task.id) || this.retryTimers.has(task.id)) continue;
      const abort = new AbortController();
      const done = Promise.resolve().then(() => task.website || task.mail ? this.runHttpDownload(task, abort.signal)
        : this.runAttachment(task, connection!.client, abort.signal)).finally(() => {
        this.flights.delete(task.id); this.schedule();
      });
      this.flights.set(task.id, { abort, done });
    }
  }
  private clearRetry(id: string) {
    clearTimeout(this.retryTimers.get(id)); this.retryTimers.delete(id); this.retries.clear(id);
  }
  private failed(task: DownloadTask, error: unknown, signal: AbortSignal, message: string) {
    const delay = !signal.aborted && error instanceof DeviceNetworkError
      ? this.retries.next(task.id, deviceRetrySettings.read()) : undefined;
    task.bytesPerSecond = undefined;
    if (delay !== undefined) {
      task.status = 'queued'; task.message = 'client.downloads.workspace.waitingRetry';
      this.retryTimers.set(task.id, setTimeout(() => { this.retryTimers.delete(task.id); this.schedule(); }, delay));
    } else {
      this.clearRetry(task.id);
      task.status = signal.aborted ? 'paused' : 'failed'; task.message = signal.aborted ? '' : message;
    }
  }
  private async runHttpDownload(task: DownloadTask, signal: AbortSignal) {
    try {
      const url = task.website?.url;
      const transfer = task.mail ? (await import('./mailDownload')).transferMailDownload : transferBrowserDownload;
      await transfer({ task, directory: `${BROWSER_DIRECTORY}/${task.id}`, signal,
        update: () => this.changed([...this.tasks]) });
      if (url) await saveDownloadLink(task, url);
      this.clearRetry(task.id);
    } catch (error) {
      task.received = 0;
      this.failed(task, error, signal, task.mail ? 'client.mail.attachmentDownloadFailed' : 'client.mobile.downloadFailedTryAgainLater');
    }
    await this.persist().catch(() => console.warn('Could not checkpoint browser download.'));
  }
  private async runAttachment(task: DownloadTask, client: DownloadClient, signal: AbortSignal) {
    let remoteId: string | undefined;
    try {
      task.status = 'preparing'; await this.persist();
      const info = await downloadRequest(() => client.open({ ...task.source, transferId: task.id }, { signal }));
      remoteId = info.id; validateFileInfo(info, undefined, client.checkSize);
      const directory = `${DIRECTORY}/${task.id}`, partial = `${directory}/.partial`;
      if (!await fs.exists(directory)) await fs.mkdir(directory);
      const resume = await fs.exists(partial) && !!info.revision && info.revision === task.revision
        && info.size === task.size && Number((await fs.stat(partial)).size) === task.received;
      if (!resume) { await fs.writeFile(partial, '', 'base64'); task.received = 0; }
      Object.assign(task, { size: info.size, revision: info.revision, mimeType: info.mimeType,
        name: info.name, status: 'downloading', message: '' });
      await this.persist();
      const started = Date.now(), initial = task.received;
      const reader = { read: (...args: Parameters<typeof client.read>) => downloadRequest(() => client.read(...args)) };
      await transferFileChunks({ client: reader, threadId: task.id, info, signal, offset: task.received, checkSize: client.checkSize,
        write: async (chunk, received) => {
          await fs.appendFile(partial, chunk.data, 'base64'); task.received = received;
          task.bytesPerSecond = (received - initial) * 1000 / Math.max(1, Date.now() - started);
          await this.persist();
        } });
      const destination = `${directory}/${info.name}`;
      await fs.mv(partial, destination);
      this.clearRetry(task.id);
      Object.assign(task, { status: 'completed', uri: `file://${encodeURI(destination)}`, completedAt: Date.now(),
        bytesPerSecond: undefined });
      await this.persist();
    } catch (error) {
      this.failed(task, error, signal, 'client.lounge.fileUnavailable');
      await this.persist().catch(() => console.warn('Could not checkpoint lounge download.'));
    } finally {
      if (remoteId) await client.close(task.id, remoteId).catch(() => console.warn('Attachment handle will expire.'));
    }
  }
}
