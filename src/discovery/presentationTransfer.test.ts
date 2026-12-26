import { beforeEach, expect, it, vi } from 'vitest';
import { maxPresentationBytes, presentationMime } from '../../vendor/shared/file-preview/office/format';
import { presentationChunkBytes as chunkSize } from '../../vendor/shared/presentation/nativeProtocol';
import { DownloadCancelled } from '../../vendor/shared/remote-chat/fileDownload';
import { savePresentationCopy } from './presentationFiles';
import { PresentationTransfer } from './presentationTransfer';

const files = vi.hoisted(() => ({
  pick: vi.fn(), info: vi.fn(), remove: vi.fn(), read: vi.fn(), target: vi.fn(), script: vi.fn(),
  write: vi.fn(), finish: vi.fn(), dispose: vi.fn(),
}));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: files.pick }));
vi.mock('expo-file-system', () => ({
  cacheDirectory: 'file:///cache/', getInfoAsync: files.info, readAsStringAsync: files.read,
  deleteAsync: files.remove, EncodingType: { Base64: 'base64' },
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'test' }));
vi.mock('../chat/fileDownloadTarget', () => ({ nativeDownloadTarget: files.target }));
vi.mock('../chat/officeScript', () => ({ readOfficeScript: files.script }));

const name = '季度计划.pptx';
const uri = 'file:///cache/selection';
const bytes = Buffer.from([80, 75, 3, 4, 253, 255]);
const write = { type: 'write', name, size: bytes.length, offset: 0, data: bytes.toString('base64') };

beforeEach(() => {
  vi.clearAllMocks();
  files.pick.mockResolvedValue({ assets: [{ name, uri }] });
  files.info.mockResolvedValue({ exists: true, size: bytes.length });
  files.read.mockResolvedValue(write.data);
  files.target.mockResolvedValue({ write: files.write, finish: files.finish, dispose: files.dispose });
  files.script.mockResolvedValue('offline');
});

it('reads only the user-selected file in sequence, releases it and loads the bundled script', async () => {
  const bridge = new PresentationTransfer();
  expect(await bridge.run({ type: 'pick', path: '/ignored' })).toEqual({ name, size: bytes.length });
  expect(await bridge.run({ type: 'read', offset: 0, path: '/ignored' })).toBe(write.data);
  expect(files.read).toHaveBeenCalledExactlyOnceWith(uri, { encoding: 'base64', position: 0, length: bytes.length });
  expect(files.remove).toHaveBeenCalledExactlyOnceWith(uri, { idempotent: true });
  await expect(bridge.run({ type: 'read', offset: 0 })).rejects.toThrow();
  expect(await bridge.run({ type: 'script', format: 'docx' })).toBe('offline');
  expect(files.script).toHaveBeenCalledExactlyOnceWith('presentation');
});

it('can open a conversation attachment without allowing a replacement file or a different path', async () => {
  const bridge = new PresentationTransfer({ name: 'old.PPT', bytes });
  await expect(bridge.run({ type: 'pick' })).rejects.toThrow();
  expect(await bridge.run({ type: 'initial' })).toEqual({ name: 'old.PPT', size: bytes.length });
  expect(await bridge.run({ type: 'read', offset: 0 })).toBe(write.data);
  expect(files.pick).not.toHaveBeenCalled();
  expect(files.read).not.toHaveBeenCalled();
});

it('treats a cancelled selection as a no-op and never reads stale file data', async () => {
  const bridge = new PresentationTransfer();
  await bridge.run({ type: 'pick' });
  files.pick.mockResolvedValueOnce({ canceled: true });
  expect(await bridge.run({ type: 'pick' })).toBeUndefined();
  await expect(bridge.run({ type: 'read', offset: 0 })).rejects.toThrow();
  expect(files.remove).toHaveBeenCalledExactlyOnceWith(uri, { idempotent: true });
  expect(files.read).not.toHaveBeenCalled();
});

it('rejects oversized or truncated files and removes only picker cache copies', async () => {
  const bridge = new PresentationTransfer();
  files.info.mockResolvedValueOnce({ exists: true, size: maxPresentationBytes + 1 });
  await expect(bridge.run({ type: 'pick' })).rejects.toThrow('client.presentations.tooLarge');
  expect(files.read).not.toHaveBeenCalled();
  files.pick.mockResolvedValueOnce({ assets: [{ name, uri: 'content://original' }] });
  await bridge.run({ type: 'pick' });
  files.read.mockResolvedValueOnce('AQ==');
  await expect(bridge.run({ type: 'read', offset: 0 })).rejects.toThrow();
  expect(files.remove).toHaveBeenCalledExactlyOnceWith(uri, { idempotent: true });
});

it('stages a bounded multichunk copy and publishes it only after the final byte', async () => {
  const bridge = new PresentationTransfer();
  const size = chunkSize + 1;
  const first = Buffer.alloc(chunkSize);
  bytes.copy(first);
  const packet = { ...write, size, data: first.toString('base64') };
  const final = { ...write, size, data: 'AQ==', offset: chunkSize };
  await bridge.run(packet);
  expect(files.finish).not.toHaveBeenCalled();
  await expect(bridge.run({ ...final, name: 'other.pptx' })).rejects.toThrow();
  expect(files.dispose).toHaveBeenCalledTimes(1);
  expect(files.finish).not.toHaveBeenCalled();
  await bridge.run(packet);
  await bridge.run(final);
  expect(files.write).toHaveBeenLastCalledWith(final.data);
  expect(files.finish).toHaveBeenCalledTimes(1);
  expect(files.dispose).toHaveBeenCalledTimes(2);
});

it('blocks invalid, oversized, non-PPTX and path-bearing downloads before any filesystem action', async () => {
  const bridge = new PresentationTransfer();
  for (const override of [{ data: 'AQ==' }, { name: '../sample.pptx' }, { name: 'old.ppt' }, { offset: -1 },
    { size: maxPresentationBytes + 1 }, { data: 'AAAAAAAA' },
    { data: Buffer.from([80, 75, 3, 5, 253, 255]).toString('base64') }]) {
    await expect(bridge.run({ ...write, ...override })).rejects.toThrow();
  }
  expect(files.target).not.toHaveBeenCalled();
  files.target.mockRejectedValueOnce(new DownloadCancelled());
  expect(await bridge.run(write)).toBe(false);
});

it('rejects overlapping writes and never publishes when the renderer exits during a save', async () => {
  const bridge = new PresentationTransfer();
  let release!: () => void;
  files.write.mockReturnValueOnce(new Promise<void>(resolve => { release = resolve; }));
  const pending = bridge.run(write);
  await vi.waitFor(() => expect(files.write).toHaveBeenCalledOnce());
  await expect(bridge.run(write)).rejects.toThrow();
  await bridge.dispose();
  release();
  await pending;
  expect(files.finish).not.toHaveBeenCalled();
  expect(files.dispose).toHaveBeenCalledOnce();
  await expect(bridge.run({ type: 'pick' })).rejects.toThrow();
});

it('writes safe device copies for project-browser fallbacks and disposes failed transfers', async () => {
  expect(await savePresentationCopy('/folder/deck.PPT', bytes)).toBe(true);
  expect(files.target).toHaveBeenCalledWith({ name: 'deck.pptx', size: bytes.length, mimeType: presentationMime,
    id: 'test' });
  expect(files.write).toHaveBeenCalledWith(write.data);
  files.write.mockRejectedValueOnce(new Error('out of space'));
  await expect(savePresentationCopy(name, bytes)).rejects.toThrow('out of space');
  expect(files.finish).toHaveBeenCalledTimes(1);
  expect(files.dispose).toHaveBeenCalledTimes(2);
});
