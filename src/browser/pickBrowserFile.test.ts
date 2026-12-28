import { beforeEach, expect, it, vi } from 'vitest';
import { pickBrowserFile } from './pickBrowserFile';
import { chunkSize } from '../discovery/readMapFile';

const picker = vi.hoisted(() => vi.fn());
const files = vi.hoisted(() => ({ getInfoAsync: vi.fn(), readAsStringAsync: vi.fn(), deleteAsync: vi.fn(),
  EncodingType: { Base64: 'base64' }, cacheDirectory: 'file:///cache/' }));
vi.mock('expo-file-system', () => files);
vi.mock('expo-document-picker', () => ({ getDocumentAsync: picker }));
vi.mock('expo-crypto', () => ({ randomUUID: vi.fn() }));

const name = '滴滴电子发票.pdf';
const uri = 'file:///cache/DocumentPicker/id.pdf';
const asset = { name, uri, mimeType: 'application/pdf' };
const pick = (signal = new AbortController().signal) => pickBrowserFile(name, signal);
beforeEach(() => {
  vi.clearAllMocks();
  picker.mockResolvedValue({ canceled: false, assets: [asset] });
  files.getInfoAsync.mockResolvedValue({ exists: true, isDirectory: false, size: 4 });
  files.readAsStringAsync.mockResolvedValue('JVBERg==');
});

it('reads only the user-selected copy, then removes that copy', async () => {
  expect(await pick()).toEqual({ name, mime: 'application/pdf', bytes: new Uint8Array([37, 80, 68, 70]) });
  expect(picker).toHaveBeenCalledWith({ multiple: false, copyToCacheDirectory: true });
  expect(files.readAsStringAsync).toHaveBeenCalledWith(uri, { encoding: 'base64', position: 0, length: 4 });
  expect(files.deleteAsync).toHaveBeenCalledWith(uri, { idempotent: true });
});

it('never touches a canceled selection or a file outside the picker cache', async () => {
  picker.mockResolvedValueOnce({ canceled: true });
  expect(await pick()).toBeUndefined();
  picker.mockResolvedValueOnce({ assets: [{ ...asset, uri: 'file:///storage/Download/report.pdf' }] });
  expect(await pick()).toBe('unavailable');
  expect(files.getInfoAsync).not.toHaveBeenCalled();
  expect(files.deleteAsync).not.toHaveBeenCalled();
});

it('discards a wrong or late selection without reading its contents', async () => {
  picker.mockResolvedValueOnce({ assets: [{ ...asset, name: 'other.pdf' }] });
  expect(await pick()).toBe('mismatch');
  const controller = new AbortController();
  controller.abort();
  expect(await pick(controller.signal)).toBeUndefined();
  expect(files.getInfoAsync).not.toHaveBeenCalled();
  expect(files.readAsStringAsync).not.toHaveBeenCalled();
  expect(files.deleteAsync).toHaveBeenCalledTimes(2);
});

it.each([{ exists: false }, { exists: true, isDirectory: true, size: 0 },
  { exists: true, size: 65 * 1024 * 1024 }, { exists: true, size: -1 }])(
  'refuses unavailable or oversized content before allocating any bytes', async info => {
    files.getInfoAsync.mockResolvedValueOnce(info);
    expect(await pick()).toBe('unavailable');
    expect(files.readAsStringAsync).not.toHaveBeenCalled();
    expect(files.deleteAsync).toHaveBeenCalledWith(uri, { idempotent: true });
  });

it('releases the cache copy even if a read fails', async () => {
  files.readAsStringAsync.mockRejectedValueOnce(new Error('read failed'));
  await expect(pick()).rejects.toThrow('read failed');
  expect(files.deleteAsync).toHaveBeenCalledWith(uri, { idempotent: true });
});

it('uses the local PDF limit instead of the relay transfer limit', async () => {
  files.getInfoAsync.mockResolvedValueOnce({ exists: true, size: 3 * 1024 * 1024 });
  files.readAsStringAsync.mockResolvedValue(Buffer.alloc(chunkSize).toString('base64'));
  const result = await pick();
  expect(result && typeof result !== 'string' && result.bytes.length).toBe(3 * 1024 * 1024);
});
