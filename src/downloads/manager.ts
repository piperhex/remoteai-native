import { t } from '../i18n';
import { exportTitleKey } from '../../vendor/shared/downloads/exportSource';
import { DeviceEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import type { AuthSession } from '../types';
import type { DownloadConnection, DownloadNative, DownloadRequest, DownloadSource, DownloadTask } from './types';
import { forwardDownloadRequest } from './transport';
import type { DeviceDownloads } from './deviceDownloads';
import type { BrowserDownloadRequest } from './browserDownload';
import type { BrowserExportMetadata } from './browserExport';

export const downloadOwner = (session: AuthSession) => JSON.stringify([session.baseUrl, session.email]);
const native: DownloadNative | undefined = NativeModules.FileDownloads;
let tasks: DownloadTask[] = [];
let deviceTasks: DownloadTask[] = [];
let remoteTasks: DownloadTask[] = [];
let connection: DownloadConnection | undefined;
const loungeConnections = new Map<string, Pick<DownloadConnection, 'owner' | 'deviceId' | 'ready' | 'client'>>();
const connectionForSource = (source: DownloadSource) => source.attachment ? loungeConnections.get(source.owner)
  : connection?.owner === source.owner && connection.deviceId === source.deviceId ? connection : undefined;
let error = '';
let deviceError = '';
let initializedRemote: Promise<void> | undefined;
let bulkTransport: ReturnType<NonNullable<DownloadConnection['client']['bulk']>['transport']>;
let unlistenBulk: (() => void) | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());
let device: DeviceDownloads | undefined;
const refreshTasks = () => { tasks = [...remoteTasks, ...deviceTasks]; emit(); };
const onDevice = (id: string) => deviceTasks.some(task => task.id === id);
async function initializeDeviceDownloads() {
  const { DeviceDownloads } = await import('./deviceDownloads');
  device ??= new DeviceDownloads(value => { deviceTasks = value; refreshTasks(); });
  await device.initialize();
  if (deviceError) { deviceError = ''; emit(); }
  return device;
}
const requireNative = () => {
  if (!native) throw new Error(t("client.mobile.installTheLatestAndroidAppToManageDownloads"));
  return native;
};

function observeBulk(value?: DownloadConnection) {
  const transport = value?.client.bulk?.transport();
  if (transport === bulkTransport) return;
  unlistenBulk?.(); bulkTransport = transport;
  unlistenBulk = transport?.onInvalidated(() => {
    if (!value) return;
    void native?.invalidateBulk?.(value.owner, value.deviceId)
      .catch(() => { error = t("client.mobile.downloadInterruptedResumeItLater"); emit(); });
  });
}

export const downloadManager = {
  subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  snapshot: () => tasks,
  connection: () => connection,
  connectionForSource,
  registerLounge(value: Pick<DownloadConnection, 'owner' | 'deviceId' | 'ready' | 'client'>) {
    const previous = loungeConnections.get(value.owner);
    if (previous?.ready === value.ready && previous.client === value.client) return;
    loungeConnections.set(value.owner, value);
    tasks = [...tasks];
    emit();
    void this.initialize().then(() => {
      if (loungeConnections.get(value.owner) !== value) return;
      if (Platform.OS === 'ios') { device?.bind(value.owner, value); return; }
      return native?.connection(value.owner, value.deviceId, value.ready ? 1 : 0);
    })
      .catch(() => { error = t('client.lounge.fileUnavailable'); emit(); });
  },
  unbindLounge(owner: string) {
    const previous = loungeConnections.get(owner);
    loungeConnections.delete(owner); tasks = [...tasks]; emit();
    if (Platform.OS === 'ios') device?.bind(owner);
    if (previous) void native?.connection(owner, previous.deviceId, 0)
      .catch(() => console.warn('Could not pause lounge downloads.'));
  },
  error: () => error || deviceError,
  initialize() {
    const local = initializeDeviceDownloads().catch(() => {
      deviceError = t('client.mobile.couldNotLoadDownloadHistory'); emit();
    }).then(() => {});
    if (Platform.OS === 'ios') return local;
    initializedRemote ??= Promise.resolve().then(async () => {
      const bridge = requireNative();
      if (bridge.setRetrySettings) {
        const { deviceRetrySettings } = await import('./retrySettings');
        const { maxRetries, intervalSeconds } = deviceRetrySettings.read();
        await bridge.setRetrySettings(maxRetries, intervalSeconds);
      }
      const changed = DeviceEventEmitter.addListener('downloadTasksChanged', (json: string) => {
        remoteTasks = JSON.parse(json) as DownloadTask[]; refreshTasks();
      });
      const requests = DeviceEventEmitter.addListener('downloadRequest', (json: string) => {
        const request = JSON.parse(json) as DownloadRequest;
        const current = connectionForSource(request.source);
        const client = current?.owner === request.source.owner && current.deviceId === request.source.deviceId
          ? current.client : undefined;
        void forwardDownloadRequest({ request, client, native: bridge })
          .catch(() => { error = t("client.mobile.downloadInterruptedResumeItLater"); emit(); });
      });
      try { remoteTasks = JSON.parse(await bridge.list()) as DownloadTask[]; error = ''; refreshTasks(); }
      catch (cause) { changed.remove(); requests.remove(); throw cause; }
    }).catch(cause => {
      initializedRemote = undefined;
      error = cause instanceof Error ? cause.message : t("client.mobile.couldNotLoadDownloadHistory"); emit();
    });
    return Promise.all([initializedRemote, local]).then(() => {});
  },
  bind(value: DownloadConnection) {
    observeBulk(value);
    const previous = connection;
    const sameSource = previous?.files === value.files && previous.owner === value.owner
      && previous.deviceId === value.deviceId;
    if (sameSource && previous.ready === value.ready && previous.mode === value.mode
      && previous.windowSize === value.windowSize
      && previous.threadId === value.threadId
      && previous.cwd === value.cwd && previous.deviceName === value.deviceName) return;
    connection = value; emit();
    if (sameSource && previous.ready === value.ready && previous.windowSize === value.windowSize) return;
    void this.initialize().then(() => {
      if (connection?.files === value.files && connection.ready === value.ready
        && connection.windowSize === value.windowSize) {
        return native?.connection(value.owner, value.deviceId, value.ready ? value.windowSize : 0);
      }
    })
      .catch(() => { error = t("client.mobile.couldNotConnectToDownloads"); emit(); });
  },
  unbind(files: DownloadConnection['files']) {
    if (connection?.files !== files) return;
    const previous = connection;
    // Pause before discarding the source. A new device must never receive an old device's read requests.
    connection = undefined; emit();
    observeBulk();
    void native?.connection(previous.owner, previous.deviceId, 0)
      .catch(() => console.warn('Could not checkpoint disconnected downloads.'));
  },
  async enqueue(source: DownloadSource) {
    await this.initialize();
    const current = connectionForSource(source);
    if (!current?.ready || current.owner !== source.owner || current.deviceId !== source.deviceId) {
      throw new Error(t("client.mobile.connectToThisComputerBeforeDownloading"));
    }
    if (!source.preview && Platform.OS === 'android' && Number(Platform.Version) < 29) {
      const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE);
      if (permission !== PermissionsAndroid.RESULTS.GRANTED) throw new Error(t("client.mobile.allowFileStorageToStartDownloading"));
    }
    if (Platform.OS === 'ios' && source.attachment) return (await initializeDeviceDownloads()).enqueue(source);
    const id = await requireNative().enqueue(JSON.stringify(source));
    if (source.attachment && tasks.some(task => task.id === id && ['paused', 'failed'].includes(task.status))) {
      await requireNative().resume(id);
    }
    return id;
  },
  async enqueueBrowser(owner: string, request: BrowserDownloadRequest) {
    return (await initializeDeviceDownloads()).enqueueBrowser(owner, request);
  },
  async enqueueMail(task: Pick<DownloadTask, 'source' | 'mail' | 'name' | 'size' | 'mimeType'>) {
    return (await initializeDeviceDownloads()).enqueueMail(task);
  },
  async beginBrowserExport(owner: string, metadata: BrowserExportMetadata) {
    return (await initializeDeviceDownloads()).beginBrowserExport(owner, metadata);
  },
  async addExport(source: DownloadSource, token: string, size: number, mimeType: string) {
    if (Platform.OS === 'ios') {
      const file = await (await initializeDeviceDownloads()).addExport(source, token, size, mimeType);
      ReactNativeBlobUtil.ios.previewDocument(file);
      return;
    }
    await this.initialize();
    if (!initializedRemote) throw new Error('client.downloads.downloadFailed');
    if (remoteTasks.length >= 500) throw new Error('client.downloads.browser.limit');
    await requireNative().addExport(token, JSON.stringify(source), size);
  },
  pause: (id: string) => onDevice(id) ? device!.pause(id) : requireNative().pause(id),
  resume: (id: string) => onDevice(id) ? device!.resume(id) : requireNative().resume(id),
  delete: (id: string) => onDevice(id) ? device!.remove(id) : requireNative().delete(id),
  previewText: (id: string) => requireNative().previewText(id),
  previewUri: (id: string) => requireNative().previewUri(id),
  discardPreview: (id: string) => requireNative().discardPreview(id),
  async readCompletedFile(task: DownloadTask) {
    if (!task.uri || task.status !== 'completed') throw new Error('client.filePreview.unavailable');
    const access = task.mail ? await import('./mailOwner') : undefined;
    access?.assertMailDownloadAccess(task);
    const data = await ReactNativeBlobUtil.fs.readFile(filePath(task), 'base64');
    access?.assertMailDownloadAccess(task);
    return data;
  },
  async exportImage(id: string) {
    if (Platform.OS === 'android' && Number(Platform.Version) < 29) {
      const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE);
      if (permission !== PermissionsAndroid.RESULTS.GRANTED) throw new Error(t("client.mobile.allowPhotoStorageAndTryAgain"));
    }
    await requireNative().exportImage(id);
  },
  async open(task: DownloadTask) {
    if (!task.uri || task.status !== 'completed') return;
    if (task.mail) (await import('./mailOwner')).assertMailDownloadAccess(task);
    const uri = filePath(task);
    if (Platform.OS === 'ios') { ReactNativeBlobUtil.ios.previewDocument(uri); return; }
    await ReactNativeBlobUtil.android.actionViewIntent(uri, task.mimeType || 'application/octet-stream');
  },
  async share(task: DownloadTask) {
    if (!task.uri || task.status !== 'completed') return;
    if (task.mail) (await import('./mailOwner')).assertMailDownloadAccess(task);
    if (Platform.OS === 'ios') { ReactNativeBlobUtil.ios.openDocument(filePath(task)); return; }
    if (task.website || task.mail) return requireNative().shareBrowserFile(filePath(task), task.mimeType || 'application/octet-stream');
    await requireNative().share(task.id);
  },
};

function filePath(task: DownloadTask) {
  const uri = task.uri ?? '';
  if (!uri.startsWith('file://')) return uri;
  const decode = task.website || task.mail || exportTitleKey(task.source) ? decodeURIComponent : decodeURI;
  return decode(uri.slice(7));
}
