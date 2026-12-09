import { beforeEach, expect, it, vi } from 'vitest';
import { activateSession, sessionEpoch } from '../api/sessionStore';
import { mailboxOwner } from '../mailbox/localCache';
import type { DownloadTask } from './types';
import { transferMailDownload } from './mailDownload';
import { assertMailDownloadAccess } from './mailOwner';
import { DeviceNetworkError } from './networkRetry';

const native = vi.hoisted(() => ({
  config: vi.fn(), fetch: vi.fn(), files: new Set<string>(), bytes: 6, type: 'application/octet-stream', range: '',
}));
vi.mock('expo-secure-store', () => ({ setItemAsync: vi.fn() }));
vi.mock('react-native-blob-util', () => ({ default: {
  config: native.config,
  fs: {
    exists: async (path: string) => native.files.has(path),
    mkdir: async (path: string) => { native.files.add(path); },
    stat: async () => ({ size: native.bytes }),
    mv: async (path: string, dest: string) => { native.files.delete(path); native.files.add(dest); },
    unlink: async (path: string) => { native.files.delete(path); },
  },
} }));
const session = { baseUrl: 'https://mail.test', email: 'reader@example.test', accessToken: 'fixture', refreshToken: 'refresh' };
const directory = '/test/cache';
function task(): DownloadTask {
  return { id: '1', source: { deviceId: 'mailbox', owner: 'owner', deviceName: '', path: 'a.pdf', scope: 'computer' },
    mail: { owner: mailboxOwner(session), accountId: 'a/b', folderId: '采购', messageId: '1.2', partId: '2' },
    size: 6, name: 'a.pdf', received: 0, status: 'queued', message: '', createdAt: 0 };
}
function run(item: DownloadTask) {
  return transferMailDownload({ task: item, directory, signal: new AbortController().signal, update: vi.fn() });
}
beforeEach(async () => {
  vi.clearAllMocks(); native.bytes = 6; native.files.clear(); native.type = 'application/octet-stream'; native.range = '';
  await activateSession(session, sessionEpoch());
  native.config.mockReturnValue({ fetch: native.fetch });
  native.fetch.mockImplementation(() => {
    native.files.add(directory + '/.partial');
    return { cancel: vi.fn(), progress: async () => ({
      info: () => ({ status: 200, headers: { 'Content-Length': '6', 'Content-Type': native.type,
        ...(native.range && { 'Content-Range': native.range }) } }),
    }) };
  });
});
it('authenticates the attachment request and publishes the exact completed file', async () => {
  const item = task();
  await run(item);
  expect(native.config).toHaveBeenCalledWith({ path: directory + '/.partial', overwrite: true, followRedirect: false });
  expect(native.fetch).toHaveBeenCalledWith('GET', 'https://mail.test/api/mailbox/accounts/a%2Fb/messages/1.2/attachments/2?folder='
    + encodeURIComponent('采购'), { authorization: 'Bearer fixture' });
  expect(item).toMatchObject({ status: 'completed', size: 6, uri: 'file:///test/cache/a.pdf' });
  expect(JSON.stringify(item)).not.toContain('Bearer');
});
it('refuses another login and cleans partial content when the file length is wrong', async () => {
  const wrong = task(); wrong.mail!.owner = 'another user';
  await expect(run(wrong)).rejects.toThrow();
  expect(native.fetch).not.toHaveBeenCalled();
  native.bytes = 3; await expect(run(task())).rejects.toThrow();
  expect(native.files.has(directory + '/.partial')).toBe(false);
  expect(native.files.has(directory + '/a.pdf')).toBe(false);
});
it('refuses a successful HTML response and lets network interruptions follow the download retry policy', async () => {
  native.type = 'text/html; charset=utf-8';
  await expect(run(task())).rejects.toThrow('client.mail.attachmentDownloadFailed');
  expect(native.files.has(directory + '/a.pdf')).toBe(false);
  expect(native.files.has(directory + '/.partial')).toBe(false);
  native.fetch.mockImplementationOnce(() => { throw new TypeError('Disconnected'); });
  await expect(run(task())).rejects.toBeInstanceOf(DeviceNetworkError);
});
it('revokes attachment access when a new profile uses the same login email and server', async () => {
  const original = { ...session, profile: { id: 'original', email: session.email, role: 'user' } };
  await activateSession(original, sessionEpoch());
  const item = task(); item.mail!.owner = mailboxOwner(original);
  expect(() => assertMailDownloadAccess(item)).not.toThrow();
  await activateSession({ ...original, profile: { ...original.profile, id: 'replacement' } }, sessionEpoch());
  expect(() => assertMailDownloadAccess(item)).toThrow('client.mail.attachmentDownloadFailed');
  await expect(run(item)).rejects.toThrow();
  expect(native.fetch).not.toHaveBeenCalled();
});
it('rejects a partial representation even when the transport returns 200 and the bytes match Content-Length', async () => {
  native.range = 'bytes 0-5/17';
  await expect(run(task())).rejects.toThrow('client.mail.attachmentDownloadFailed');
  expect(native.files.has(directory + '/a.pdf')).toBe(false);
  expect(native.files.has(directory + '/.partial')).toBe(false);
});
