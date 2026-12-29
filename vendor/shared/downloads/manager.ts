import { randomUUID } from '../crypto/randomUUID';
import { DownloadPolicyError } from '../remote-chat/policy';
import { DownloadCancelled } from '../remote-chat/fileDownload';
import { BulkError } from '../remote-chat/bulkLimits';
import { normalizeFileError } from '../remote-chat/fileErrors';
import { syncErrorMessage } from '../conversation/sync/errors';
import { canRetryDownload, DownloadRetry } from '../remote-chat/downloadRetry';
import { saveDownload } from './saveDownload';
import { openBrowserDownload, type DownloadOpener } from './openDownload';
import { shareBrowserDownload } from './shareDownload';
import { deleteDownload, listDownloads, storeChunk, storeDownload } from './storage';
import { portableFilename } from './portableFilename';
import { isNoteExport } from './exportSource';
import { transferDownload } from './transfer';
import { monitorDownloadSpeed } from './monitorDownloadSpeed';
import type { DownloadConnection, DownloadSource, DownloadTask } from './types';
import { sshDownloadClient } from '../terminal/sshDownloadClient';
import { managedDownloadHandler, subscribeManagedDownloads } from './managedTasks';
import { browserDownloadConnected, controlBrowserDownload } from './browserTasks';
import { downloadBackend, type DownloadSnapshot } from './backend';
import { reconcileDownloads } from './synchronization';
import { browserRetrySettings } from './browserRetrySettings';

const MAX_ACTIVE_DOWNLOADS = 2;
const MAX_DOWNLOAD_RECORDS = 500;
const LOST_LEASE = Symbol('lost download lease');
export const downloadOwner = (session: { baseUrl: string; email: string }) =>
  JSON.stringify([session.baseUrl, session.email.toLowerCase()]);

export class WebDownloadManager {
  constructor() {
    subscribeManagedDownloads(() => { this.tasks = [...this.tasks]; this.pauseDisconnected();
      this.emit(); this.schedule(); });
  }
  private tasks: DownloadTask[] = [];
  private listeners = new Set<() => void>();
  private current?: DownloadConnection;
  private connections = new Map<DownloadConnection['files'], DownloadConnection>();
  private loungeConnections = new Map<string, Omit<DownloadConnection, 'files'>>();
  private initialization?: Promise<void>;
  private failure = '';
  private flights = new Map<string, { controller: AbortController; done: Promise<void> }>();
  private readonly retries = new DownloadRetry();
  private readonly retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly paused = new Set<string>();
  private readonly localTasks = new Set<string>();
  private refreshFlight?: Promise<void>;
  private hostRevision = 0;
  private hostActive = new Set<string>();
  private readonly claimedTasks = new Map<string, number>();
  private claimSerial = 0;
  get claimRevision() { return this.claimSerial; }
  private readonly pendingExports = new Set<string>();
  snapshot = () => this.tasks;
  connection = () => this.current;
  connectionForFile = (files: DownloadConnection['files']) => this.connections.get(files);
  connectionForProjectBrowser = (client: NonNullable<DownloadConnection['projectBrowser']>) =>
    [...this.connections.values()].find(connection => connection.projectBrowser === client);
  connectionForGit = (git: NonNullable<DownloadConnection['git']>) =>
    [...this.connections.values()].find(connection => connection.git === git);
  connectionForSsh = (ssh: NonNullable<DownloadConnection['ssh']>) =>
    [...this.connections.values()].find(connection => connection.ssh === ssh);
  connectionForSource = (source: Pick<DownloadSource, 'owner' | 'deviceId'>) =>
    [...this.connections.values(), ...this.loungeConnections.values()].find(connection => connection.owner === source.owner
      && connection.deviceId === source.deviceId);
  registerLounge(connection: Omit<DownloadConnection, 'files'>) {
    const previous = this.loungeConnections.get(connection.owner);
    if (previous?.ready === connection.ready && previous.client === connection.client
      && previous.deviceName === connection.deviceName) return;
    this.loungeConnections.set(connection.owner, connection);
    // Subscribers derive each task's action availability from its connection.
    this.tasks = [...this.tasks];
    this.pauseDisconnected(); this.emit(); this.schedule();
  }
  unbindLounge(owner: string) {
    this.loungeConnections.delete(owner); this.tasks = [...this.tasks]; this.pauseDisconnected(); this.emit();
  }
  error = () => this.failure;
  retryAttempt = (id: string) => this.retryTimers.has(id) ? this.retries.attempt(id) : 0;
  retryLimit = (id: string) => this.retries.limit(id);
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private emit = () => { this.listeners.forEach(listener => listener()); };
  private update = (task: DownloadTask) => {
    this.tasks = this.tasks.map(current => current.id === task.id ? task : current);
    this.emit();
  };
  initialize = () => this.initialization ??= listDownloads().then(tasks => {
    this.tasks = tasks.map(task => ({ ...task, bytesPerSecond: undefined,
      ...(task.browser && task.status !== 'completed' ? { browser: { ...task.browser,
        awaitingConfirmation: false, canResume: false }, message: 'client.downloads.browser.unavailable' } : {}),
      status: task.browser && task.status !== 'completed' ? 'failed'
        : ['queued', 'preparing', 'downloading', 'verifying'].includes(task.status) ? 'paused'
        : task.status === 'saving' ? 'ready' : task.status }));
    this.emit();
  }).catch(() => {
    this.failure = '无法读取下载记录，请检查浏览器存储空间后重试。';
    this.emit();
  });

  /** Merge host records without scheduling another window's queued or running transfers. */
  refresh = (): Promise<void> => this.refreshFlight ??= this.refreshHost().finally(() => {
    this.refreshFlight = undefined;
  });
  private async refreshHost() {
    const backend = downloadBackend();
    if (!backend?.refresh) return;
    await this.initialize();
    const before = new Map(this.tasks.map(task => [task.id, task]));
    const writing = new Set(this.pendingExports);
    const claims = [...this.claimedTasks.keys()];
    const revision = this.hostRevision;
    const snapshot = await backend.refresh(claims);
    if (revision !== this.hostRevision) return;
    await this.mergeHostSnapshot(snapshot, before, writing, claims);
  }
  /** A frame can predate a new local claim. Reconcile only leases held before this
   * watch was opened, including claims lost to another executor during an outage. */
  async receiveHostSnapshot(snapshot: DownloadSnapshot, registeredAt = 0) {
    const revision = ++this.hostRevision;
    await this.initialize();
    if (revision !== this.hostRevision) return;
    if (snapshot.ownedIds && registeredAt) {
      const owned = new Set(snapshot.ownedIds);
      for (const [id, serial] of this.claimedTasks) {
        if (serial > registeredAt || owned.has(id)) continue;
        this.claimedTasks.delete(id);
        this.localTasks.delete(id);
        this.clearRetry(id);
        this.flights.get(id)?.controller.abort(LOST_LEASE);
      }
      // More pushes may arrive after the old claim was removed but before its
      // transfer finished unwinding. None should protect this executor's stale row.
      const stopping = [...this.flights.values()].filter(flight => flight.controller.signal.reason === LOST_LEASE)
        .map(flight => flight.done);
      if (stopping.length) await Promise.all(stopping);
      if (revision !== this.hostRevision) return;
    }
    const before = new Map(this.tasks.map(task => [task.id, task]));
    const requested = snapshot.pauseIds.filter(id => this.claimedTasks.has(id));
    await this.mergeHostSnapshot(snapshot, before, new Set(this.pendingExports), requested);
  }
  private async mergeHostSnapshot(snapshot: DownloadSnapshot, before: Map<string, DownloadTask>,
    writing: Set<string>, claims: string[]) {
    const revision = this.hostRevision;
    const active = new Set(snapshot.activeIds);
    this.hostActive = active;
    for (const id of claims) {
      if (!snapshot.pauseIds.includes(id) && active.has(id)) continue;
      const flight = this.flights.get(id);
      if (flight) flight.controller.abort();
      else if (snapshot.pauseIds.includes(id)) await this.pause(id);
      else { this.claimedTasks.delete(id); this.localTasks.delete(id); }
    }
    if (revision !== this.hostRevision) return;
    // A native staging file is private until the final write succeeds, including if a refresh
    // finishes after a failed write has already removed the file.
    const tasks = snapshot.tasks.filter(task => !writing.has(task.id) && !this.pendingExports.has(task.id));
    this.tasks = reconcileDownloads({ current: this.tasks, before, snapshot: { ...snapshot, tasks },
      protectedIds: new Set([...this.flights.keys(), ...this.localTasks]) });
    this.failure = ''; this.emit();
  }

  bind(connection: DownloadConnection) {
    this.connections.clear();
    this.register(connection);
  }
  /** Desktop workspaces retain independent connections while navigating between computers. */
  register(connection: DownloadConnection, selected = true) {
    this.connections.set(connection.files, connection);
    if (selected) this.current = connection;
    this.pauseDisconnected();
    this.emit();
    this.schedule();
  }
  private pauseDisconnected() {
    for (const task of this.tasks) {
      if (!this.connected(task)) {
        this.flights.get(task.id)?.controller.abort();
        if (this.retryTimers.has(task.id)) void this.pause(task.id).catch(() => this.storageFailed());
      }
    }
  }
  unbind(client: DownloadConnection['files']) {
    this.connections.delete(client);
    if (this.current?.files === client) this.current = [...this.connections.values()].at(-1);
    this.pauseDisconnected();
    this.emit();
  }
  private connected(task: DownloadTask) {
    if (task.browser) return browserDownloadConnected(task);
    if (task.sync || task.website || task.mailAttachment) return managedDownloadHandler(task)?.connected(task);
    return this.connectionForSource(task.source)?.ready;
  }
  taskConnected = (task: DownloadTask) => this.hostActive.has(task.id) || !!this.connected(task);
  /** Generated files already have all their bytes. Publish a new snapshot without a remote transfer. */
  async addExport(source: DownloadSource, file: Blob, website?: string) {
    await this.initialize();
    if (this.failure) throw new Error(this.failure);
    // Empty notes are valid Markdown. Other export formats must include a payload.
    const emptyNote = isNoteExport(source) && file.type.split(';')[0] === 'text/markdown';
    if (!source.owner || (!file.size && !emptyNote) || portableFilename(source.path) !== source.path) {
      throw new Error('client.downloads.downloadFailed');
    }
    if (this.full()) throw new Error('client.downloads.browser.limit');
    const id = randomUUID();
    this.pendingExports.add(id);
    const backend = downloadBackend();
    const task: DownloadTask = { id, source, name: source.path, size: file.size, mimeType: file.type, website,
      status: 'preparing', received: 0, createdAt: Date.now(), message: '' };
    try {
      // Browser storage commits the Blob and its record together. The native writer first needs a
      // staging file, then finalizes the record after it has checked coverage of every byte.
      await backend?.reset(task);
      const done: DownloadTask = { ...task, status: 'completed', received: file.size, completedAt: Date.now() };
      await storeChunk(done, 0, file);
      this.tasks = [...this.tasks, done];
    } catch (error) {
      await backend?.remove(id).catch(() => this.storageFailed());
      throw error;
    } finally { this.pendingExports.delete(id); }
    this.emit();
    return id;
  }
  private full() { return this.tasks.length + this.pendingExports.size >= MAX_DOWNLOAD_RECORDS; }
  /** Browser engines own their transfer; snapshots must never enter the file-transfer scheduler. */
  async updateBrowser(task: DownloadTask) {
    await this.initialize();
    if (this.failure) throw new Error(this.failure);
    if (!task.browser) return;
    const exists = this.tasks.some(current => current.id === task.id);
    if (!exists && this.full()) throw new Error('client.downloads.browser.limit');
    await storeDownload(task);
    if (exists) this.update(task);
    else { this.tasks = [...this.tasks.filter(current => current.id !== task.id), task]; this.emit(); }
  }
  async updateManaged(task: DownloadTask) {
    if (this.tasks.some(current => current.id === task.id)) await this.persist(task);
  }
  async enqueueManaged(task: DownloadTask) {
    await this.initialize();
    if (this.failure) throw new Error(this.failure);
    if (!managedDownloadHandler(task) || this.full()) {
      throw new Error('CONVERSATION_SYNC_FAILED');
    }
    await this.storeQueued(task);
    // A host refresh can publish the newly stored id while the native claim is pending.
    this.tasks = [...this.tasks.filter(current => current.id !== task.id), task];
    this.emit(); this.schedule();
    return task.id;
  }
  async enqueue(source: DownloadSource) {
    await this.initialize();
    if (this.failure) throw new Error(this.failure);
    const existing = this.tasks.find(task => task.source.owner === source.owner
      && task.source.deviceId === source.deviceId && task.source.path === source.path
      && task.source.scope === source.scope && task.source.threadId === source.threadId
      && task.source.cwd === source.cwd
      && task.source.preview === source.preview
      && task.source.gitCommit === source.gitCommit
      && task.source.sshSessionId === source.sshSessionId
      && task.source.attachment?.id === source.attachment?.id
      && ['queued', 'preparing', 'downloading', 'verifying', 'saving', 'paused'].includes(task.status));
    if (existing) { await this.resume(existing.id); return existing.id; }
    if (this.full()) throw new Error('client.downloads.browser.limit');
    const task: DownloadTask = { id: randomUUID(), source,
      name: source.path.split(/[\\/]/).pop() || 'download', status: 'queued',
      received: 0, size: 0, createdAt: Date.now(), message: '' };
    await this.storeQueued(task);
    this.tasks = [...this.tasks.filter(current => current.id !== task.id), task];
    this.emit(); this.schedule();
    return task.id;
  }
  async pause(id: string) {
    const browserTask = this.tasks.find(task => task.id === id && task.browser);
    if (browserTask) return controlBrowserDownload(browserTask, 'pause');
    if (!this.flights.has(id) && !this.claimedTasks.has(id)) await downloadBackend()?.pause?.(id);
    this.paused.add(id);
    this.clearRetry(id);
    const flight = this.flights.get(id);
    if (flight) { flight.controller.abort(); await flight.done; }
    this.localTasks.delete(id);
    const task = this.tasks.find(task => task.id === id);
    if (task && task.status === 'queued') {
      const paused: DownloadTask = { ...task, status: 'paused', message: '' };
      // Remove it from scheduling before yielding to storage or a finishing sibling download.
      this.update(paused);
      await storeDownload(paused);
    }
    if (this.claimedTasks.delete(id)) await downloadBackend()?.release?.(id);
  }
  async resume(id: string) {
    let task = this.tasks.find(task => task.id === id);
    if (task?.browser) return controlBrowserDownload(task, 'resume');
    if (!task || this.flights.has(id) || ['completed', 'ready', 'saving'].includes(task.status)) return;
    await downloadBackend()?.pause?.(id);
    await this.refresh();
    task = this.tasks.find(task => task.id === id);
    if (!task || ['completed', 'ready', 'saving'].includes(task.status)) return;
    this.clearRetry(id);
    this.paused.delete(id);
    const queued = { ...task, status: 'queued' as const, message: '' };
    await this.storeQueued(queued); this.update(queued);
    this.schedule();
  }
  async remove(id: string) {
    const browserTask = this.tasks.find(task => task.id === id && task.browser);
    if (browserTask) await controlBrowserDownload(browserTask, 'remove');
    else await this.pause(id);
    const task = this.tasks.find(task => task.id === id);
    if (task) await managedDownloadHandler(task)?.remove?.(task);
    await deleteDownload(id);
    this.tasks = this.tasks.filter(task => task.id !== id);
    this.localTasks.delete(id);
    this.paused.delete(id);
    this.emit();
  }
  async save(id: string) {
    const task = this.tasks.find(task => task.id === id);
    if (task?.mailAttachment && !this.connected(task)) return;
    if (task?.browser) return;
    if (task?.sync) return;
    if (!task || !['completed', 'ready'].includes(task.status)) return;
    // Invoke the picker in the click stack before an IndexedDB await consumes user activation.
    const saving = saveDownload(task, () => undefined);
    this.update({ ...task, status: 'saving', exported: true,
      message: task.status === 'completed' ? '' : task.message });
    try {
      const confirmed = await saving;
      await this.persist({ ...task, exported: true, status: confirmed ? 'completed' : 'ready',
        message: confirmed ? '已保存到设备' : '已开始保存，请在浏览器下载列表中确认。' });
    } catch (error) {
      const invalid = error instanceof BulkError && error.code === 'INTEGRITY_FAILED';
      await this.persist({ ...task, status: invalid ? 'failed' : 'ready', verified: invalid ? false : task.verified,
        message: invalid ? error.message : error instanceof DownloadCancelled ? ''
        : '保存未完成，文件仍已就绪，可再次保存。' });
      if (!(error instanceof DownloadCancelled)) throw error;
    }
  }
  async open(id: string, opener: DownloadOpener = openBrowserDownload) {
    const task = this.tasks.find(task => task.id === id);
    if (task?.mailAttachment && !this.connected(task)) return;
    if (task?.browser) return controlBrowserDownload(task, 'open');
    if (task?.sync) return;
    if (!task || !['completed', 'ready'].includes(task.status)) return;
    try { await opener(task); }
    catch (error) {
      if (error instanceof BulkError && error.code === 'INTEGRITY_FAILED') {
        await this.persist({ ...task, status: 'failed', verified: false, message: error.message });
      }
      throw error;
    }
  }
  share(id: string) { return this.open(id, shareBrowserDownload); }
  private async persist(task: DownloadTask) {
    await storeDownload(task);
    this.update(task);
  }
  private async storeQueued(task: DownloadTask) {
    await storeDownload(task);
    const backend = downloadBackend();
    if (backend?.claim) {
      if (!await backend.claim(task.id)) return;
      this.claimedTasks.set(task.id, ++this.claimSerial);
    }
    this.localTasks.add(task.id);
  }
  private schedule() {
    if (this.failure) return;
    for (const task of this.tasks) {
      if (this.flights.size >= MAX_ACTIVE_DOWNLOADS) return;
      const connection = this.connectionForSource(task.source);
      if (task.browser || task.status !== 'queued' || this.flights.has(task.id)
        || (downloadBackend()?.refresh && !this.localTasks.has(task.id))
        || this.retryTimers.has(task.id) || this.paused.has(task.id)
        || !this.connected(task)) continue;
      const controller = new AbortController();
      const done = Promise.resolve().then(() => this.run(task, connection, controller.signal)).finally(() => {
        this.flights.delete(task.id); this.schedule();
      });
      this.flights.set(task.id, { controller, done });
    }
  }
  private async run(task: DownloadTask, connection: Omit<DownloadConnection, 'files'> | undefined,
    signal: AbortSignal) {
    const backend = downloadBackend();
    let claimed = false;
    let retrying = false;
    const speed = monitorDownloadSpeed(value => { task = value; this.update(value); });
    try {
      if (backend?.claim) {
        claimed = this.claimedTasks.has(task.id) || await backend.claim(task.id);
        if (!claimed) { this.localTasks.delete(task.id); return; }
        if (!this.claimedTasks.has(task.id)) this.claimedTasks.set(task.id, ++this.claimSerial);
      }
      signal.throwIfAborted();
      task = { ...task, status: 'preparing', preparation: undefined, completedAt: undefined };
      await this.persist(task);
      const managed = managedDownloadHandler(task);
      if (managed) {
        const completed = await managed.run({ task, signal, update: speed.update });
        signal.throwIfAborted();
        speed.stop(); this.clearRetry(task.id); await this.persist(completed); return;
      }
      if (!connection) throw new Error('CONVERSATION_SYNC_CLOSED');
      const client = task.source.sshSessionId ? connection.ssh
        && sshDownloadClient(connection.ssh, task.source.sshSessionId) : connection.client;
      if (!client) throw new Error('client.ssh.closed');
      await transferDownload({ task, client, signal,
        mode: () => this.connectionForSource(task.source)?.mode ?? 'offline',
        update: speed.update });
      signal.throwIfAborted();
      speed.stop();
      this.clearRetry(task.id);
      await this.persist({ ...task, status: 'ready', bytesPerSecond: undefined,
        completedAt: Date.now() });
    } catch (error) {
      speed.stop();
      // The new owner is authoritative. Do not overwrite it with a local pause checkpoint.
      if (signal.reason !== LOST_LEASE) retrying = await this.recordFailure(task, error, signal);
    } finally {
      speed.stop();
      // A short retry timer can expire while the failure checkpoint is still being written.
      if (!retrying || signal.aborted) {
        this.localTasks.delete(task.id);
        if (this.claimedTasks.delete(task.id) && claimed) {
          await backend?.release?.(task.id).catch(() => this.storageFailed());
        }
      }
    }
  }
  private async recordFailure(task: DownloadTask, error: unknown, signal: AbortSignal) {
    error = normalizeFileError(error);
    const paused = signal.aborted || error instanceof DownloadCancelled
      || (error instanceof BulkError && error.code === 'CANCELLED');
    const retrying = canRetryDownload(error) && managedDownloadHandler(task)?.retryable?.(error) !== false
      && !signal.aborted && !this.paused.has(task.id) && this.connected(task) && this.deferRetry(task);
    task = { ...task, status: retrying ? 'queued' : paused ? 'paused' : 'failed', bytesPerSecond: undefined,
      message: retrying ? '下载暂时中断，正在重试…' : signal.aborted ? ''
        : error instanceof DownloadPolicyError || error instanceof BulkError ? error.message
        : '下载未完成，请检查连接和存储空间后重试。' };
    if (task.sync && !signal.aborted) task.message = syncErrorMessage(error);
    if (task.website && !paused && !retrying) task.message = 'client.downloads.browser.failed';
    if (task.mailAttachment && !paused && !retrying) task.message =
      error instanceof Error && error.message === 'client.mail.attachmentTooLarge'
        ? error.message : 'client.mail.attachmentDownloadFailed';
    this.update(task);
    try { await storeDownload(task); return !!retrying; }
    catch {
      this.clearRetry(task.id); this.update({ ...task, status: 'failed' }); this.storageFailed();
      return false;
    }
  }
  private deferRetry(task: DownloadTask) {
    const delay = this.retries.next(task.id, browserRetrySettings.read());
    if (delay === undefined) return false;
    this.retryTimers.set(task.id, setTimeout(() => { this.retryTimers.delete(task.id); this.schedule(); }, delay));
    return true;
  }
  private clearRetry(id: string) {
    clearTimeout(this.retryTimers.get(id)); this.retryTimers.delete(id); this.retries.clear(id);
  }
  private storageFailed() { this.failure = '无法保存下载进度，请检查浏览器存储空间。'; this.emit(); }
}

export const downloadManager = new WebDownloadManager();
