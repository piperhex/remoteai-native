import { beforeEach, expect, it, vi } from 'vitest';
import { folderDownloadSource, noteDownloadSource, readMarkdown } from '../../vendor/shared/notes/markdownFiles';
import { maxNoteBytes } from '../../vendor/shared/notes/model';
import { DownloadCancelled } from '../../vendor/shared/remote-chat/fileDownload';
import { nativeNoteFiles } from './noteFiles';

const files = vi.hoisted(() => ({
  pick: vi.fn(), info: vi.fn(), read: vi.fn(), download: vi.fn(), addExport: vi.fn(),
  target: { write: vi.fn(), finish: vi.fn(), dispose: vi.fn() },
}));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: files.pick }));
vi.mock('expo-file-system', () => ({
  getInfoAsync: files.info, readAsStringAsync: files.read, EncodingType: { Base64: 'base64' },
}));
vi.mock('../chat/fileDownloadTarget', () => ({ managedExportTarget: files.download }));
vi.mock('../downloads/manager', () => ({ downloadManager: { addExport: files.addExport } }));

const name = '清单.md';
const source = noteDownloadSource('account', name);
const uri = 'file:///cache/picked';
const markdown = '## 装备\r\n\r\n- [ ] 相机 📷  \r\n';
const signal = new AbortController().signal;
beforeEach(() => {
  vi.resetAllMocks();
  files.download.mockImplementation(async publish => {
    files.target.finish.mockImplementation(() => publish('temporary-file'));
    return files.target;
  });
  files.pick.mockResolvedValue({ canceled: false, assets: [{ uri, name }] });
});

it('imports UTF-8 from the cached document even if the provider has no MIME type or size', async () => {
  files.info.mockResolvedValue({ exists: true, size: Buffer.byteLength(markdown), isDirectory: false });
  files.read.mockResolvedValue(Buffer.from(markdown).toString('base64'));
  const selected = await nativeNoteFiles.pick();
  expect(files.pick).toHaveBeenCalledWith({ type: '*/*', multiple: true, copyToCacheDirectory: true });
  expect(files.read).not.toHaveBeenCalled();
  await expect(readMarkdown(selected, signal)).resolves.toEqual([{ title: '清单', markdown }]);
  expect(files.read).toHaveBeenCalledWith(uri, { encoding: 'base64' });
});

it('ignores a cancelled picker and checks the cached file before loading any bytes', async () => {
  files.pick.mockResolvedValueOnce({ canceled: true });
  await expect(nativeNoteFiles.pick()).resolves.toEqual([]);
  expect(files.info).not.toHaveBeenCalled();
  files.info.mockResolvedValueOnce({ exists: false });
  await expect(nativeNoteFiles.pick()).rejects.toMatchObject({ issue: 'importFailed' });
  files.info.mockResolvedValueOnce({ exists: true, size: maxNoteBytes + 1 });
  await expect(readMarkdown(await nativeNoteFiles.pick(), signal)).rejects.toMatchObject({ issue: 'importLimit' });
  expect(files.read).not.toHaveBeenCalled();
});

it('publishes a complete multi-chunk document with the original UTF-8 bytes', async () => {
  const text = markdown.repeat(10000);
  await expect(nativeNoteFiles.save(source, text)).resolves.toBe('saved');
  expect(files.addExport).toHaveBeenCalledExactlyOnceWith(source, 'temporary-file',
    Buffer.byteLength(text), 'text/markdown');
  expect(source).toMatchObject({ path: name, owner: 'account', deviceId: 'notes', scope: 'computer' });
  const chunks = files.target.write.mock.calls.map(([chunk]) => Buffer.from(chunk, 'base64'));
  expect(chunks.length).toBeGreaterThan(1);
  expect(Buffer.concat(chunks).toString('utf8')).toEqual(text);
  expect(files.target.finish).toHaveBeenCalledOnce();
  expect(files.target.dispose).toHaveBeenCalledOnce();
});

it('publishes the folder archive bytes without converting binary data to text', async () => {
  const folder = folderDownloadSource('account', '旅行计划');
  const archive = Uint8Array.of(80, 75, 3, 4, 0, 253, 255, 128);
  await expect(nativeNoteFiles.save(folder, archive)).resolves.toBe('saved');
  expect(folder).toMatchObject({ path: '旅行计划.zip', deviceId: 'notes', owner: 'account' });
  expect(files.addExport).toHaveBeenCalledExactlyOnceWith(folder, 'temporary-file', archive.length, 'application/zip');
  expect(files.target.write).toHaveBeenCalledExactlyOnceWith(Buffer.from(archive).toString('base64'));
  expect(files.target.dispose).toHaveBeenCalledOnce();
});

it('registers an empty note without inventing any file bytes', async () => {
  await expect(nativeNoteFiles.save(source, '')).resolves.toBe('saved');
  expect(files.target.write).not.toHaveBeenCalled();
  expect(files.addExport).toHaveBeenCalledExactlyOnceWith(source, 'temporary-file', 0, 'text/markdown');
  expect(files.target.dispose).toHaveBeenCalledOnce();
});

it('releases the staged file and preserves the download limit error', async () => {
  files.addExport.mockRejectedValueOnce(new Error('client.downloads.browser.limit'));
  await expect(nativeNoteFiles.save(source, markdown)).rejects.toThrow('client.downloads.browser.limit');
  expect(files.target.dispose).toHaveBeenCalledOnce();
});

it('handles declined storage permission and discards partial exports', async () => {
  files.download.mockRejectedValueOnce(new DownloadCancelled());
  await expect(nativeNoteFiles.save(source, markdown)).resolves.toBe('cancelled');
  expect(files.target.write).not.toHaveBeenCalled();
  files.target.write.mockRejectedValueOnce(new Error('disk full'));
  await expect(nativeNoteFiles.save(source, markdown)).rejects.toThrow('disk full');
  expect(files.target.finish).not.toHaveBeenCalled();
  expect(files.addExport).not.toHaveBeenCalled();
  expect(files.target.dispose).toHaveBeenCalledOnce();
});
