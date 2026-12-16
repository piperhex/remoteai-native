import { beforeEach, expect, it, vi } from 'vitest';
import type { DownloadConnection, DownloadRequest, DownloadTask } from './types';
import { BulkTransport } from '../../vendor/shared/remote-chat/bulkTransport';
import { downloadBulkClient } from '../../vendor/shared/remote-chat/client/bulkClient';
import { NativeBulkChannel } from '../../vendor/shared/remote-chat/nativeBulkChannel';
import type { ChatLink } from '../../vendor/shared/remote-chat/link';

const mocks = vi.hoisted(() => ({
  events: new Map<string, (value: string) => void>(),
  platform: { OS: 'android', Version: 35 },
  ios: { previewDocument: vi.fn(), openDocument: vi.fn() },
  saveOnDevice: vi.fn(),
  bridge: { list: vi.fn(), enqueue: vi.fn(), pause: vi.fn(), resume: vi.fn(), delete: vi.fn(), share: vi.fn(),
    connection: vi.fn(), accept: vi.fn(), invalidateBulk: vi.fn(), addExport: vi.fn() },
}));
vi.mock('react-native', () => ({ NativeModules: { FileDownloads: mocks.bridge },
  Platform: mocks.platform, PermissionsAndroid: {},
  DeviceEventEmitter: { addListener: (event: string, callback: (value: string) => void) => {
    mocks.events.set(event, callback);
    return { remove: () => mocks.events.delete(event) };
  } },
}));
vi.mock('react-native-blob-util', () => ({ default: { android: { actionViewIntent: vi.fn() }, ios: mocks.ios } }));
vi.mock('./deviceDownloads', () => ({ DeviceDownloads: class {
  initialize = async () => {};
  addExport = mocks.saveOnDevice;
} }));

function connection(): DownloadConnection {
  const files = { open: vi.fn(), read: vi.fn(), close: vi.fn() };
  return { owner: 'owner', deviceId: 'pc', deviceName: 'PC', ready: true, mode: 'direct', windowSize: 5,
    threadId: 'thread', cwd: 'F:/project', files, client: { ...files, browse: vi.fn() } };
}
beforeEach(() => {
  vi.resetModules(); vi.resetAllMocks(); mocks.events.clear();
  mocks.platform.OS = 'android';
  mocks.bridge.list.mockResolvedValue('[]');
  mocks.bridge.connection.mockResolvedValue(undefined);
  mocks.bridge.accept.mockResolvedValue(true);
  mocks.bridge.invalidateBulk.mockResolvedValue(undefined);
});

it('previews, reopens and shares the same iOS note when its title contains # and %', async () => {
  mocks.platform.OS = 'ios';
  const { downloadManager } = await import('./manager');
  const source = { owner: 'owner', deviceId: 'notes', deviceName: 'Notes', scope: 'computer' as const,
    path: '周报 #1 100%.md' };
  const path = '/Documents/downloads/id/' + source.path;
  mocks.saveOnDevice.mockResolvedValue(path);
  await downloadManager.addExport(source, 'token', 12, 'text/markdown');
  expect(mocks.saveOnDevice).toHaveBeenCalledExactlyOnceWith(source, 'token', 12, 'text/markdown');
  expect(mocks.ios.previewDocument).toHaveBeenCalledExactlyOnceWith(path);
  const task: DownloadTask = { id: 'id', name: source.path, status: 'completed', source,
    uri: 'file:///Documents/downloads/id/' + encodeURIComponent(source.path),
    size: 12, received: 12, createdAt: 1, message: '' };
  await downloadManager.open(task);
  expect(mocks.ios.previewDocument).toHaveBeenNthCalledWith(2, path);
  await downloadManager.share(task);
  expect(mocks.ios.openDocument).toHaveBeenCalledExactlyOnceWith(path);
  expect(mocks.bridge.addExport).not.toHaveBeenCalled();
});

it('registers a zero-byte note through the Android download service without enqueueing a remote read', async () => {
  const { downloadManager } = await import('./manager');
  const source = { owner: 'owner', deviceId: 'notes', deviceName: 'Notes', scope: 'computer' as const,
    path: 'Notes #1.md' };
  await downloadManager.addExport(source, 'token', 0, 'text/markdown');
  expect(mocks.bridge.addExport).toHaveBeenCalledExactlyOnceWith('token', JSON.stringify(source), 0);
  expect(mocks.bridge.enqueue).not.toHaveBeenCalled();
  expect(mocks.bridge.connection).not.toHaveBeenCalled();
});

it('publishes a generated map on Android using a cache token without connecting to a computer', async () => {
  const { downloadManager } = await import('./manager');
  const source = { owner: 'owner', deviceId: 'mind-map', deviceName: 'Map', scope: 'computer' as const,
    path: '工作计划.rmind' };
  await downloadManager.addExport(source, 'token', 34, 'application/vnd.remoteai.rmind');
  expect(mocks.bridge.addExport).toHaveBeenCalledExactlyOnceWith('token', JSON.stringify(source), 34);
  expect(mocks.bridge.connection).not.toHaveBeenCalled();
  expect(mocks.bridge.enqueue).not.toHaveBeenCalled();
  const saved = { source, id: 'map', name: source.path, size: 34, received: 34, status: 'completed' };
  mocks.events.get('downloadTasksChanged')!(JSON.stringify([saved]));
  expect(downloadManager.snapshot()).toEqual([saved]);
});

it('shares a completed local file offline by task ID and ignores unfinished files', async () => {
  const { downloadManager } = await import('./manager');
  const task: DownloadTask = { id: 'saved-file', name: 'app.apk', status: 'completed',
    source: { owner: 'owner', deviceId: 'pc', deviceName: 'PC', scope: 'computer', path: 'app.apk' },
    uri: 'content://media/external/downloads/1', size: 10, received: 10, createdAt: 1, message: '' };
  await downloadManager.share(task);
  expect(mocks.bridge.share).toHaveBeenCalledExactlyOnceWith(task.id);
  await downloadManager.share({ ...task, status: 'downloading' });
  await downloadManager.share({ ...task, uri: undefined });
  expect(mocks.bridge.share).toHaveBeenCalledOnce();
  expect(mocks.bridge.connection).not.toHaveBeenCalled();
});

it('keeps lounge transfers available without a computer and never routes them to another account', async () => {
  const { downloadManager } = await import('./manager');
  const lounge = { ...connection(), deviceId: 'lounge-attachments' };
  vi.mocked(lounge.client.read).mockResolvedValue({ offset: 0, data: 'AA==' });
  downloadManager.registerLounge(lounge); await downloadManager.initialize();
  await vi.waitFor(() => expect(mocks.bridge.connection).toHaveBeenCalledWith('owner', 'lounge-attachments', 1));
  const previous = downloadManager.snapshot();
  downloadManager.registerLounge({ ...lounge, ready: false });
  expect(downloadManager.snapshot()).not.toBe(previous);
  downloadManager.registerLounge(lounge);
  const source = { owner: 'owner', deviceId: 'lounge-attachments', deviceName: 'Lounge', scope: 'computer',
    path: 'file.pdf', attachment: { id: 'attachment' } };
  mocks.events.get('downloadRequest')!(JSON.stringify({ requestId: 'lounge', taskId: 'task', operation: 'read',
    source, remoteId: 'handle', offset: 0, length: 1 }));
  await vi.waitFor(() => expect(lounge.client.read).toHaveBeenCalledOnce());
  const computer = connection(); downloadManager.bind(computer);
  downloadManager.unbindLounge('owner');
  mocks.events.get('downloadRequest')!(JSON.stringify({ requestId: 'late-lounge', taskId: 'task', operation: 'read',
    source, remoteId: 'handle', offset: 0, length: 1 }));
  await vi.waitFor(() => expect(mocks.bridge.accept).toHaveBeenCalledWith('late-lounge', null, true));
  expect(computer.client.read).not.toHaveBeenCalled();
});

it('continues forwarding native task requests after the last download view unsubscribes', async () => {
  const { downloadManager } = await import('./manager');
  const current = connection();
  vi.mocked(current.client.read).mockResolvedValue({ offset: 262144, data: 'AA==' });
  downloadManager.bind(current);
  await downloadManager.initialize();
  const unsubscribe = downloadManager.subscribe(vi.fn());
  unsubscribe();
  const request: DownloadRequest = { requestId: 'request', taskId: 'task', operation: 'read', remoteId: 'handle',
    offset: 262144, length: 1, source: { owner: 'owner', deviceId: 'pc', deviceName: 'PC',
      scope: 'project', path: 'F:/project/a.zip' } };
  mocks.events.get('downloadRequest')!(JSON.stringify(request));
  await vi.waitFor(() => expect(mocks.bridge.accept).toHaveBeenCalled());
  expect(current.client.read).toHaveBeenCalledWith({ threadId: 'task', id: 'handle', offset: 262144, length: 1 });
  expect(mocks.bridge.pause).not.toHaveBeenCalled();
  expect(mocks.bridge.connection).not.toHaveBeenCalledWith('owner', 'pc', 0);
});

it('does not resubmit connection or disk work for unrelated chat updates', async () => {
  const { downloadManager } = await import('./manager');
  const current = connection();
  downloadManager.bind(current); await downloadManager.initialize();
  for (let i = 0; i < 20; i++) downloadManager.bind({ ...current });
  downloadManager.bind({ ...current, threadId: 'another-thread' });
  await Promise.resolve();
  expect(mocks.bridge.connection).toHaveBeenCalledTimes(1);
  expect(mocks.bridge.list).toHaveBeenCalledTimes(1);
});

it('pauses disconnected tasks and never forwards their reads to a newly selected computer', async () => {
  const { downloadManager } = await import('./manager');
  const first = connection();
  downloadManager.bind(first); await downloadManager.initialize();
  downloadManager.unbind(first.files);
  const second = { ...connection(), deviceId: 'another-pc' };
  downloadManager.bind(second);
  await Promise.resolve();
  mocks.events.get('downloadRequest')!(JSON.stringify({ requestId: 'late', taskId: 'task', operation: 'read',
    source: { owner: 'owner', deviceId: 'pc' }, remoteId: 'handle', offset: 0, length: 1 }));
  await vi.waitFor(() => expect(mocks.bridge.accept).toHaveBeenCalledWith('late', null, true));
  expect(mocks.bridge.connection).toHaveBeenCalledWith('owner', 'pc', 0);
  expect(second.client.read).not.toHaveBeenCalled();
});

it('updates the native window when an administrator changes the count during a download', async () => {
  const { downloadManager } = await import('./manager');
  const current = connection();
  downloadManager.bind(current); await downloadManager.initialize();
  expect(mocks.bridge.connection).toHaveBeenLastCalledWith('owner', 'pc', 5);
  downloadManager.bind({ ...current, windowSize: 2 });
  await vi.waitFor(() => expect(mocks.bridge.connection).toHaveBeenLastCalledWith('owner', 'pc', 2));
  downloadManager.bind({ ...current, ready: false });
  await vi.waitFor(() => expect(mocks.bridge.connection).toHaveBeenLastCalledWith('owner', 'pc', 0));
});

it('restores saved tasks and releases failed initialization listeners before retrying', async () => {
  const { downloadManager } = await import('./manager');
  mocks.bridge.list.mockRejectedValueOnce(new Error('Unavailable'));
  await downloadManager.initialize();
  expect(mocks.events.size).toBe(0);
  mocks.bridge.list.mockResolvedValue('[{"id":"saved","status":"paused","received":262144}]');
  await downloadManager.initialize();
  expect(downloadManager.snapshot()).toEqual([{ id: 'saved', status: 'paused', received: 262144 }]);
  expect(mocks.events.size).toBe(2);
});

it('invalidates native downloads when the file channel closes without changing the chat mode', async () => {
  const { downloadManager } = await import('./manager');
  const current = connection();
  const transport = new BulkTransport(); transport.setMode('direct');
  const channel = new NativeBulkChannel(); transport.attach(channel, 'native');
  current.client.bulk = downloadBulkClient({ peer: () => 'pc', supported: () => true,
    link: () => ({ bulk: transport }) as ChatLink, request: vi.fn() });
  downloadManager.bind(current); await downloadManager.initialize();
  downloadManager.pause('task'); channel.close();
  expect(mocks.bridge.pause).toHaveBeenCalledWith('task');
  expect(mocks.bridge.resume).not.toHaveBeenCalled();
  expect(mocks.bridge.invalidateBulk).toHaveBeenCalledOnce();
  expect(mocks.bridge.invalidateBulk).toHaveBeenCalledWith('owner', 'pc');
  downloadManager.unbind(current.files);
  transport.invalidate(); expect(mocks.bridge.invalidateBulk).toHaveBeenCalledOnce();
});
