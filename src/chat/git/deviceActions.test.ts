import { Buffer } from 'buffer';
import { beforeEach, expect, it, vi } from 'vitest';
import type { DownloadClient } from '../../../vendor/shared/remote-chat/downloads';
import { gitDeviceActions } from './deviceActions';

const mock = vi.hoisted(() => ({
  copy: vi.fn(), choose: vi.fn(), info: vi.fn(), read: vi.fn(), remove: vi.fn(),
  target: vi.fn(), write: vi.fn(), finish: vi.fn(), dispose: vi.fn(), download: vi.fn(),
}));
vi.mock('expo-clipboard', () => ({ setStringAsync: mock.copy }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'export-id' }));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: mock.choose }));
vi.mock('expo-file-system', () => ({
  getInfoAsync: mock.info, readAsStringAsync: mock.read, deleteAsync: mock.remove,
  cacheDirectory: 'file:///cache/', EncodingType: { Base64: 'base64' },
}));
vi.mock('../fileDownloadTarget', () => ({ nativeDownloadTarget: mock.target }));
vi.mock('../../downloads/gitPatch', () => ({ saveGitPatch: mock.download }));

beforeEach(() => {
  vi.resetAllMocks();
  mock.target.mockResolvedValue({ write: mock.write, finish: mock.finish, dispose: mock.dispose });
});

it('uses the device clipboard and reports rejected writes', async () => {
  mock.copy.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  const actions = gitDeviceActions();
  await actions.copy('patch');
  expect(mock.copy).toHaveBeenCalledWith('patch');
  await expect(actions.copy('patch')).rejects.toThrow('client.gitExtras.copyFailed');
});

it('preserves exact UTF-8 bytes in multi-block exports and disposes failed writes', async () => {
  const patch = 'diff --git a/中文 b/中文\n+' + 'a'.repeat(250_000) + '\n';
  await gitDeviceActions().savePatch(patch);
  expect(mock.target).toHaveBeenCalledWith({
    id: 'export-id', name: 'changes.patch', mimeType: 'text/x-patch', size: Buffer.byteLength(patch),
  });
  expect(mock.write).toHaveBeenCalledTimes(2);
  const content = Buffer.concat(mock.write.mock.calls.map(([part]) => Buffer.from(part, 'base64')));
  expect(content.toString('utf8')).toBe(patch);
  expect(mock.finish).toHaveBeenCalledOnce();
  expect(mock.dispose).toHaveBeenCalledOnce();
  mock.write.mockRejectedValueOnce(new Error('disk'));
  await expect(gitDeviceActions().savePatch('patch')).rejects.toThrow('client.downloads.couldNotSave');
  expect(mock.finish).toHaveBeenCalledOnce();
  expect(mock.dispose).toHaveBeenCalledTimes(2);
});

it('accepts text from the picker and removes only the local cache copy', async () => {
  const patch = 'diff --git a/标题 b/标题\r\n+你好\n';
  const file = { canceled: false, assets: [{ uri: 'file:///cache/changes.patch' }] };
  mock.choose.mockResolvedValueOnce({ canceled: true }).mockResolvedValueOnce(file);
  mock.info.mockResolvedValue({ exists: true, isDirectory: false, size: Buffer.byteLength(patch) });
  mock.read.mockResolvedValue(Buffer.from(patch).toString('base64'));
  expect(await gitDeviceActions().loadPatch()).toBeNull();
  expect(mock.read).not.toHaveBeenCalled();
  expect(await gitDeviceActions().loadPatch()).toEqual(patch);
  expect(mock.remove).toHaveBeenCalledWith(file.assets[0].uri, { idempotent: true });
  mock.choose.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'content://provider/file' }] });
  expect(await gitDeviceActions().loadPatch()).toEqual(patch);
  expect(mock.remove).toHaveBeenCalledOnce();
});

it('rejects oversized or binary imports before sending content to the Git service', async () => {
  const file = { canceled: false, assets: [{ uri: 'file:///cache/bad.patch' }] };
  mock.choose.mockResolvedValue(file);
  mock.info.mockResolvedValueOnce({ exists: true, size: 2 * 1024 * 1024 + 1 })
    .mockResolvedValueOnce({ exists: true, size: 2 });
  await expect(gitDeviceActions().loadPatch()).rejects.toThrow('client.gitExtras.tooLarge');
  expect(mock.read).not.toHaveBeenCalled();
  mock.read.mockResolvedValue(Buffer.from([0xff, 0x00]).toString('base64'));
  await expect(gitDeviceActions().loadPatch()).rejects.toThrow('client.gitExtras.patchInvalid');
  expect(mock.remove).toHaveBeenCalledTimes(2);
});

it('delegates historical patches to the existing download client', async () => {
  const downloads = {} as DownloadClient;
  const hash = 'b'.repeat(40);
  await gitDeviceActions(downloads).downloadPatch('/project', hash);
  expect(mock.download).toHaveBeenCalledWith(downloads, '/project', hash);
  await expect(gitDeviceActions().downloadPatch('/project', hash)).rejects.toThrow('client.git.connectTo');
});
