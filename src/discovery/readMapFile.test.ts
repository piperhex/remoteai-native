import { beforeEach, expect, it, vi } from 'vitest';
import { chunkSize, readMapDownload } from './readMapFile';
import type { DownloadTask } from '../downloads/types';

const files = vi.hoisted(() => ({
  getInfoAsync: vi.fn(), readAsStringAsync: vi.fn(), deleteAsync: vi.fn(), copyAsync: vi.fn(),
  cacheDirectory: 'file:///cache/', EncodingType: { Base64: 'base64' },
}));
vi.mock('expo-file-system', () => files);
vi.mock('expo-crypto', () => ({ randomUUID: () => 'unique' }));

const task = { size: chunkSize + 2, uri: 'content://media/external/downloads/2' } as DownloadTask;
const local = 'file:///cache/read-map-unique';
beforeEach(() => {
  vi.resetAllMocks();
  files.getInfoAsync.mockResolvedValue({ exists: true, size: task.size, isDirectory: false });
  files.readAsStringAsync.mockResolvedValueOnce(Buffer.alloc(chunkSize).toString('base64'))
    .mockResolvedValueOnce('AP8=');
});

it('reads the MediaStore file in bounded chunks and removes only its temporary copy', async () => {
  const bytes = await readMapDownload(task, new AbortController().signal);
  expect(files.copyAsync).toHaveBeenCalledExactlyOnceWith({ from: task.uri, to: local });
  expect(files.readAsStringAsync).toHaveBeenLastCalledWith(local,
    { position: chunkSize, length: 2, encoding: 'base64' });
  expect(bytes.slice(-2)).toEqual(new Uint8Array([0, 255]));
  expect(files.deleteAsync).toHaveBeenCalledExactlyOnceWith(local, { idempotent: true });
});

it('reopens a private file directly without moving or deleting it', async () => {
  const result = await readMapDownload({ ...task, uri: 'file:///store/map.xmind' }, new AbortController().signal);
  expect(result.byteLength).toBe(task.size);
  expect(files.copyAsync).not.toHaveBeenCalled();
  expect(files.deleteAsync).not.toHaveBeenCalled();
});

it('rejects a missing or resized file before making a temporary copy', async () => {
  files.getInfoAsync.mockResolvedValueOnce({ exists: false }).mockResolvedValueOnce({ exists: true, size: 2 });
  const signal = new AbortController().signal;
  await expect(readMapDownload(task, signal)).rejects.toThrow('client.mindMap.fileError');
  await expect(readMapDownload(task, signal)).rejects.toThrow('client.mindMap.fileError');
  expect(files.copyAsync).not.toHaveBeenCalled();
});

it('cleans up incomplete copies and stops reading after the user leaves', async () => {
  const controller = new AbortController();
  files.copyAsync.mockRejectedValueOnce(new Error('out of space')).mockImplementationOnce(() => controller.abort());
  await expect(readMapDownload(task, controller.signal)).rejects.toThrow('out of space');
  await expect(readMapDownload(task, controller.signal)).rejects.toThrow('client.mindMap.fileError');
  expect(files.readAsStringAsync).not.toHaveBeenCalled();
  expect(files.deleteAsync).toHaveBeenCalledTimes(2);
});
