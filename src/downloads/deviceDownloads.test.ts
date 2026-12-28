import { beforeEach, expect, it, vi } from 'vitest';
import * as SecureStore from 'expo-secure-store';
import { DeviceDownloads } from './deviceDownloads';
import { canCopyDownloadLink, readDownloadLink } from './downloadLink';
import { capturePdf, pdfName, websitePdf, type CachedPdf } from '../browser/browserPdfCache';
import { deviceRetrySettings } from './retrySettings';
import type { DownloadSource, DownloadTask } from './types';
import type { DownloadClient } from '../../vendor/shared/remote-chat/downloads';

const mock = vi.hoisted(() => ({
  files: new Map<string, Buffer>(), settings: '', index: '', count: 0, fetch: vi.fn(), mailTransfer: vi.fn(),
  secure: new Map<string, string>(),
}));
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'private',
  setItemAsync: vi.fn(async (key: string, value: string) => { mock.secure.set(key, value); }),
  getItemAsync: async (key: string) => mock.secure.get(key),
  deleteItemAsync: async (key: string) => { mock.secure.delete(key); },
}));
vi.mock('./mailOwner', () => ({ assertMailDownloadAccess: vi.fn() }));
vi.mock('./mailDownload', () => ({ transferMailDownload: mock.mailTransfer }));
vi.mock('expo-crypto', () => ({ randomUUID: () => `10000000-0000-4000-8000-${String(++mock.count).padStart(12, '0')}` }));
vi.mock('expo-sqlite/kv-store', () => ({ default: {
  getItem: async () => mock.index, setItem: async (_: string, value: string) => { mock.index = value; },
  getItemSync: () => mock.settings, setItemSync: (_: string, value: string) => { mock.settings = value; },
} }));
vi.mock('react-native-blob-util', () => ({ default: { config: ({ path }: { path: string }) => ({
  fetch: (method: string, url: string) => mock.fetch(path, method, url),
}), fs: {
  dirs: { DocumentDir: '/app', CacheDir: '/cache' }, exists: async (path: string) => mock.files.has(path),
  mkdir: async (path: string) => { mock.files.set(path, Buffer.alloc(0)); },
  writeFile: async (path: string, data: string) => { mock.files.set(path, Buffer.from(data, 'base64')); },
  appendFile: async (path: string, data: string) => {
    mock.files.set(path, Buffer.concat([mock.files.get(path)!, Buffer.from(data, 'base64')]));
  },
  stat: async (path: string) => ({ size: mock.files.get(path)!.length }),
  cp: async (from: string, to: string) => { mock.files.set(to, Buffer.from(mock.files.get(from)!)); },
  mv: async (from: string, to: string) => { mock.files.set(to, mock.files.get(from)!); mock.files.delete(from); },
  unlink: async (path: string) => {
    for (const key of mock.files.keys()) if (key === path || key.startsWith(`${path}/`)) mock.files.delete(key);
  },
} } }));

const source: DownloadSource = { owner: 'alice', deviceId: 'lounge-attachments', deviceName: 'Lounge',
  scope: 'computer', path: 'report 100%.pdf', attachment: { id: '10000000-0000-4000-8000-000000000099',
    device: '10000000-0000-4000-8000-000000000098', name: 'report 100%.pdf', mime: 'application/pdf',
    size: 700001, kind: 'file', grant: 'signed' } };
const bytes = Buffer.alloc(700001, 149);
function client(): DownloadClient {
  return { open: vi.fn(async () => ({ id: '10000000-0000-4000-8000-000000000097',
    name: source.path, size: bytes.length, revision: 'revision', mimeType: 'application/pdf' })),
  read: vi.fn(async ({ offset, length }) => ({ offset, data: bytes.subarray(offset, offset + length).toString('base64') })),
  close: vi.fn(async () => {}), browse: vi.fn(), checkSize: vi.fn() };
}
beforeEach(() => { mock.files.clear(); mock.secure.clear(); mock.index = ''; mock.settings = ''; mock.count = 0; });

it('reuses pending, paused and failed mail downloads across clicks and queue reloads', async () => {
  const request = { name: 'report.pdf', size: 2, source: { ...source, attachment: undefined, deviceId: 'mailbox' },
    mail: { owner: 'reader', accountId: 'inbox1', folderId: 'INBOX', messageId: '27', partId: '2' } };
  let tasks: DownloadTask[] = [];
  let reject!: (cause: Error) => void;
  mock.mailTransfer.mockImplementation(({ signal, task }) => new Promise<void>((_, fail) => {
    task.status = 'downloading'; reject = fail;
    signal.addEventListener('abort', () => fail(new Error('paused')), { once: true });
  }));
  const downloads = new DeviceDownloads(value => { tasks = value; });
  const [id, duplicate] = await Promise.all([downloads.enqueueMail(request), downloads.enqueueMail(request)]);
  expect(duplicate).toBe(id);
  await vi.waitFor(() => expect(tasks[0].status).toBe('downloading'));
  expect(await downloads.enqueueMail(request)).toBe(id);
  await downloads.pause(id);
  expect(tasks[0].status).toBe('paused');
  const restored = new DeviceDownloads(value => { tasks = value; });
  expect(await restored.enqueueMail(request)).toBe(id);
  await vi.waitFor(() => expect(tasks[0].status).toBe('downloading'));
  reject(new Error('unavailable'));
  await vi.waitFor(() => expect(tasks[0].status).toBe('failed'));
  expect(await restored.enqueueMail(request)).toBe(id);
  await vi.waitFor(() => expect(tasks[0].status).toBe('downloading'));
  expect(tasks).toHaveLength(1);
  await restored.pause(id);
});

it('retries interrupted website transfers at the configured interval and cancels a pending retry on pause', async () => {
  vi.useFakeTimers();
  try {
    let tasks: DownloadTask[] = [];
    const downloads = new DeviceDownloads(value => { tasks = value; });
    deviceRetrySettings.save({ maxRetries: 2, intervalSeconds: 3 });
    mock.fetch.mockReset().mockImplementation(() => ({
      progress: async () => ({ info: () => ({ status: 503, headers: {} }) }),
    }));
    const id = await downloads.enqueueBrowser('alice', { downloadUrl: 'https://example.test/file' });
    await vi.advanceTimersByTimeAsync(2999);
    expect(mock.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(mock.fetch).toHaveBeenCalledTimes(2);
    await downloads.pause(id);
    await vi.advanceTimersByTimeAsync(6000);
    expect(mock.fetch).toHaveBeenCalledTimes(2);
    expect(tasks[0].status).toBe('paused');
    deviceRetrySettings.save({ maxRetries: 0, intervalSeconds: 1 });
    await downloads.resume(id);
    await vi.advanceTimersByTimeAsync(6000);
    expect(mock.fetch).toHaveBeenCalledTimes(3);
    expect(tasks[0].status).toBe('failed');
  } finally { vi.useRealTimers(); }
});

it('keeps empty and populated Markdown exports separate across an iOS restart', async () => {
  const note = { owner: 'alice', deviceId: 'notes', scope: 'computer' as const, deviceName: 'Notes',
    path: '行程 #1.md' };
  const mime = 'text/markdown';
  const token = '10000000-0000-4000-8000-000000000099';
  const staged = '/cache/managed-export-' + token;
  const bytes = Buffer.from('# 清晨\r\n\r\n相机 📷  \r\n');
  let tasks: DownloadTask[] = [];
  const downloads = new DeviceDownloads(value => { tasks = value; });
  mock.files.set(staged, Buffer.alloc(0));
  for (const path of ['empty.rmind', '../empty.md', 'folder\\empty.md', '.hidden.md']) {
    await expect(downloads.addExport({ ...note, path }, token, 0, mime)).rejects.toThrow();
  }
  await expect(downloads.addExport(note, token, 1, mime)).rejects.toThrow();
  await expect(downloads.addExport(note, token, 0, 'image/png')).rejects.toThrow();
  expect(tasks).toEqual([]);
  const empty = await downloads.addExport(note, token, 0, mime);
  mock.files.set(staged, bytes);
  const full = await downloads.addExport(note, token, bytes.length, mime);
  const restored = new DeviceDownloads(value => { tasks = value; });
  await restored.initialize();
  expect(tasks.map(task => decodeURIComponent(task.uri!.slice(7)))).toEqual([empty, full]);
  expect(tasks[0]).toMatchObject({ source: note, mimeType: mime, size: 0, received: 0, status: 'completed' });
  expect(mock.files.get(empty)).toHaveLength(0);
  await restored.remove(tasks[0].id);
  expect(mock.files.has(empty)).toBe(false);
  expect(mock.files.get(full)).toEqual(bytes);
  expect(mock.index).not.toContain('相机');
});

it('persists a non-empty note ZIP across iOS restarts and rejects mismatched sources', async () => {
  const archive = { owner: 'alice', deviceId: 'notes', scope: 'computer' as const, deviceName: 'Notes',
    path: '周末行程.zip' };
  const mime = 'application/zip';
  const token = '10000000-0000-4000-8000-000000000099';
  const staged = '/cache/managed-export-' + token;
  const bytes = Buffer.from([80, 75, 5, 6, ...Array(18).fill(0)]);
  let tasks: DownloadTask[] = [];
  const downloads = new DeviceDownloads(value => { tasks = value; });
  mock.files.set(staged, Buffer.alloc(0));
  await expect(downloads.addExport(archive, token, 0, mime)).rejects.toThrow();
  mock.files.set(staged, bytes);
  for (const overrides of [{ path: 'folder.md' }, { path: '../folder.zip' }, { deviceId: 'mind-map' }]) {
    await expect(downloads.addExport({ ...archive, ...overrides }, token, bytes.length, mime)).rejects.toThrow();
  }
  await expect(downloads.addExport(archive, token, bytes.length, 'text/markdown')).rejects.toThrow();
  const path = await downloads.addExport(archive, token, bytes.length, mime);
  const restored = new DeviceDownloads(value => { tasks = value; });
  await restored.initialize();
  expect(tasks).toHaveLength(1);
  expect(tasks[0]).toMatchObject({ source: archive, mimeType: mime, size: bytes.length, status: 'completed' });
  expect(mock.files.get(path)).toEqual(bytes);
  await restored.remove(tasks[0].id);
  expect(mock.files.has(path)).toBe(false);
});

it('persists separate iOS map snapshots offline and removes only the selected export', async () => {
  const map = { owner: 'alice', deviceId: 'mind-map', scope: 'computer' as const, deviceName: 'Map',
    path: '工作 计划.rmind' };
  const token = '10000000-0000-4000-8000-000000000099';
  const staged = '/cache/managed-export-' + token;
  const mime = 'application/vnd.remoteai.rmind';
  let tasks: DownloadTask[] = [];
  const downloads = new DeviceDownloads(value => { tasks = value; });
  mock.files.set(staged, Buffer.from('one'));
  await expect(downloads.addExport(map, token, 4, mime)).rejects.toThrow('client.mindMap.fileError');
  await expect(downloads.addExport({ ...map, path: '../file.rmind' }, token, 3, mime)).rejects.toThrow();
  expect(tasks).toEqual([]);
  const first = await downloads.addExport(map, token, 3, mime);
  mock.files.set(staged, Buffer.from('two'));
  const second = await downloads.addExport(map, token, 3, mime);
  expect(mock.files.has(staged)).toBe(false);
  const restored = new DeviceDownloads(value => { tasks = value; });
  await restored.initialize();
  expect(tasks.map(task => decodeURIComponent(task.uri!.slice(7)))).toEqual([first, second]);
  expect(tasks[0]).toMatchObject({ source: map, mimeType: mime, status: 'completed', received: 3, size: 3 });
  expect(mock.files.get(first)?.toString()).toBe('one');
  await restored.remove(tasks[0].id);
  expect(tasks).toHaveLength(1);
  expect(mock.files.has(first)).toBe(false);
  expect(mock.files.get(second)?.toString()).toBe('two');
});

it('publishes page-generated bytes as a shareable download and discards incomplete exports', async () => {
  let tasks: DownloadTask[] = [];
  const downloads = new DeviceDownloads(value => { tasks = value; });
  const metadata = { pageUrl: 'https://example.test/report', name: '报告#.md', size: 5, mimeType: 'text/markdown' };
  const interrupted = await downloads.beginBrowserExport('alice', metadata);
  await interrupted.write(0, 'AAE=', 2);
  await expect(interrupted.finish()).rejects.toThrow('Incomplete browser download');
  await interrupted.discard();
  expect(tasks).toHaveLength(0);
  expect([...mock.files.keys()].some(path => path.endsWith('.partial'))).toBe(false);

  const download = await downloads.beginBrowserExport('alice', metadata);
  await download.write(0, 'AAE=', 2);
  await download.write(2, 'Av7/', 3);
  await download.finish();
  const [task] = tasks;
  expect(canCopyDownloadLink(task)).toBe(false);
  expect(mock.secure.size).toBe(0);
  expect(task).toMatchObject({ name: '报告#.md', status: 'completed', received: 5, size: 5,
    mimeType: 'text/markdown', source: { owner: 'alice', deviceName: 'example.test' } });
  expect(mock.files.get(decodeURIComponent(task.uri!.slice(7)))).toEqual(Buffer.from([0, 1, 2, 254, 255]));
  await downloads.remove(task.id);
  expect(tasks).toHaveLength(0);
});

it('keeps a link only in memory when secure storage is unavailable and drops it on removal', async () => {
  vi.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('storage unavailable'));
  let tasks: DownloadTask[] = [];
  const downloads = new DeviceDownloads(value => { tasks = value; });
  const downloadUrl = 'https://example.test/report?sig=abc%2B123';
  const file = await downloads.beginBrowserExport('alice', { pageUrl: 'https://example.test/',
    name: 'report.txt', mimeType: 'text/plain', size: 2, downloadUrl });
  await file.write(0, 'aGk=', 2);
  await file.finish();
  const [task] = tasks;
  expect(task.status).toBe('completed');
  expect(canCopyDownloadLink(task)).toBe(true);
  expect(await readDownloadLink(task)).toBe(downloadUrl);
  expect(mock.index).not.toContain(downloadUrl);
  expect(mock.secure.size).toBe(0);
  const restored = new DeviceDownloads(value => { tasks = value; });
  await restored.initialize();
  expect(canCopyDownloadLink(tasks[0])).toBe(false);
  await downloads.remove(task.id);
  expect(await readDownloadLink(task)).toBeUndefined();
});

it('only publishes a complete PDF when the user saves its private cached response', async () => {
  let tasks: DownloadTask[] = [];
  const downloads = new DeviceDownloads(value => { tasks = value; });
  const metadata = { pageUrl: 'https://example.test/page', name: 'Report.pdf', size: 3, mimeType: 'application/pdf',
    downloadUrl: 'https://example.test/Report.pdf?download=1' };
  const open = vi.fn<(file: CachedPdf) => void>();
  const file = await capturePdf(metadata, open);
  expect(file.previewOnly).toBe(true);
  await expect(file.write(1, 'YWJj', 3)).rejects.toThrow();
  await expect(file.write(0, 'YWJjZA==', 4)).rejects.toThrow();
  await expect(file.finish()).rejects.toThrow();
  expect(open).not.toHaveBeenCalled();
  await file.write(0, 'YWJj', 3);
  await file.finish();
  const [pdf] = open.mock.calls[0];
  await file.discard();
  expect(mock.files.get(pdf.file)?.toString()).toBe('abc');
  expect(tasks).toEqual([]);
  const saved = await downloads.beginBrowserExport('alice', pdf.metadata);
  await saved.copy(pdf.file);
  await saved.finish();
  await pdf.discard();
  expect(mock.files.has(pdf.file)).toBe(false);
  expect(tasks).toHaveLength(1);
  expect(tasks[0]).toMatchObject({ name: 'Report.pdf', status: 'completed', size: 3 });
  expect(await readDownloadLink(tasks[0])).toBe(metadata.downloadUrl);
  expect(mock.index).not.toContain(metadata.downloadUrl);
  expect(mock.files.get(decodeURIComponent(tasks[0].uri!.slice(7)))?.toString()).toBe('abc');
});

it('identifies PDF response types, long attachment names and URL names before truncation', () => {
  const downloadUrl = 'https://example.test/path/%E6%8A%A5%E5%91%8A.PDF?token=sample';
  expect(websitePdf('alice', { downloadUrl })?.name).toBe('报告.PDF');
  const long = '文'.repeat(70);
  expect(websitePdf('alice', { downloadUrl, contentDisposition: 'attachment; filename="' + long + '.pdf"' })?.name)
    .toBe('文'.repeat(56) + '.pdf');
  expect(pdfName('../paper', 'APPLICATION/PDF; version=1.7')).toBe('paper.pdf');
  expect(pdfName('paper.pdf.exe')).toBeUndefined();
  expect(websitePdf('alice', { downloadUrl, downloadName: 'paper.zip' })).toBeUndefined();
});

it('tracks website downloads without a connection and restarts a paused transfer', async () => {
  let tasks: DownloadTask[] = [];
  const downloads = new DeviceDownloads(value => { tasks = value; });
  mock.fetch.mockReset().mockImplementationOnce((path: string) => {
    let reject!: (error: Error) => void;
    const transfer = new Promise((_resolve, fail) => { reject = fail; });
    return Object.assign(transfer, {
      progress: (_options: unknown, onProgress: (received: number, size: number) => void) => {
        mock.files.set(path, Buffer.from('a')); onProgress(1, 3); return transfer;
      },
      cancel: (done: () => void) => { reject(new Error('cancelled')); done(); },
    });
  }).mockImplementationOnce((path: string) => ({
    progress: async () => {
      mock.files.set(path, Buffer.from('abc'));
      return { info: () => ({ status: 200, headers: { 'Content-Type': 'text/plain' } }) };
    },
  }));
  const url = 'https://example.test/download?file=report&sig=a%2Bb&file=two';
  const id = await downloads.enqueueBrowser('alice', { downloadUrl: url, downloadName: 'fallback.txt',
    contentDisposition: "attachment; filename=fallback.txt; filename*=UTF-8''%E6%8A%A5%E5%91%8A%23.txt" });
  await vi.waitFor(() => expect(tasks[0]).toMatchObject({ status: 'downloading', received: 1, size: 3 }));
  await downloads.pause(id);
  expect(tasks[0].status).toBe('paused');
  expect(await readDownloadLink(tasks[0])).toBe(url);
  expect([...mock.files.keys()].some(path => path.endsWith('/.partial'))).toBe(false);
  await downloads.resume(id);
  await vi.waitFor(() => expect(tasks[0]).toMatchObject({ status: 'completed', name: '报告#.txt', received: 3, size: 3 }));
  expect(mock.fetch).toHaveBeenCalledTimes(2);
  expect(mock.fetch).toHaveBeenLastCalledWith(expect.stringMatching(/\/\.partial$/), 'GET', url);
  expect(mock.index).not.toContain(url);
  const restored = new DeviceDownloads(value => { tasks = value; });
  await restored.initialize();
  expect(canCopyDownloadLink(tasks[0])).toBe(true);
  expect(await readDownloadLink(tasks[0])).toBe(url);
  expect(await readDownloadLink({ ...tasks[0], source: { ...tasks[0].source, owner: 'bob' } })).toBeUndefined();
  expect(mock.files.get(decodeURIComponent(tasks[0].uri!.slice(7)))).toEqual(Buffer.from('abc'));
  await restored.remove(id);
  expect(mock.secure.size).toBe(0);
  expect(tasks).toHaveLength(0);
});

it('persists authenticated iOS downloads, restores completed files offline and removes stored bytes', async () => {
  let tasks: DownloadTask[] = [];
  const downloads = new DeviceDownloads(value => { tasks = value; });
  const transport = client();
  downloads.bind('alice', { ready: true, client: transport });
  const id = await downloads.enqueue(source);
  await vi.waitFor(() => expect(tasks[0].status).toBe('completed'));
  const path = decodeURI(tasks[0].uri!.slice(7));
  expect(mock.files.get(path)).toEqual(bytes);
  expect(transport.close).toHaveBeenCalledOnce();
  expect(transport.checkSize).toHaveBeenCalledWith(bytes.length, undefined);
  const restored = new DeviceDownloads(value => { tasks = value; });
  await restored.initialize();
  expect(tasks[0]).toMatchObject({ id, status: 'completed', received: bytes.length, source });
  await restored.remove(id);
  expect(tasks).toEqual([]); expect(mock.files.has(path)).toBe(false);
  expect(JSON.parse(mock.index)).toEqual([]);
});

it('checkpoints paused ranges, resumes after restart and isolates account connections', async () => {
  let tasks: DownloadTask[] = [];
  const downloads = new DeviceDownloads(value => { tasks = value; });
  const transport = client();
  const release: (() => void)[] = [];
  vi.mocked(transport.read).mockImplementation(async ({ offset, length }) => {
    if (offset > 0) await new Promise<void>(resolve => { release.push(resolve); });
    return { offset, data: bytes.subarray(offset, offset + length).toString('base64') };
  });
  downloads.bind('alice', { ready: true, client: transport });
  const id = await downloads.enqueue(source);
  await vi.waitFor(() => expect(tasks[0].received).toBe(262144));
  const paused = downloads.pause(id);
  release.forEach(resolve => resolve()); await paused;
  expect(tasks[0].status).toBe('paused');
  const restored = new DeviceDownloads(value => { tasks = value; });
  await restored.initialize();
  const wrongAccount = client();
  restored.bind('bob', { ready: true, client: wrongAccount });
  await restored.resume(id);
  expect(wrongAccount.open).not.toHaveBeenCalled();
  const resumed = client(); restored.bind('alice', { ready: true, client: resumed });
  await vi.waitFor(() => expect(tasks[0].status).toBe('completed'));
  expect(vi.mocked(resumed.read).mock.calls[0][0].offset).toBe(262144);
  expect(mock.files.get(decodeURI(tasks[0].uri!.slice(7)))).toEqual(bytes);
});
