import { afterEach, expect, it, vi } from 'vitest';
import { activateSession, sessionEpoch } from '../api/sessionStore';
import { createNativeMailbox, fetchMailResponse } from './transport';

const native = vi.hoisted(() => ({ configure: vi.fn(), fetch: vi.fn() }));
vi.mock('react-native-blob-util', () => ({ default: { config: native.configure } }));
vi.mock('expo-secure-store', () => ({ setItemAsync: vi.fn(async () => undefined) }));
afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); });

function response(status: number, data: unknown) {
  return Object.assign(Promise.resolve({ info: () => ({ status }), text: () => JSON.stringify(data) }),
    { cancel: vi.fn() });
}

it('refuses an insecure endpoint and stops a redirect before a mailbox credential can be replayed', async () => {
  native.configure.mockReturnValue({ fetch: native.fetch });
  native.fetch.mockReturnValue(response(307, {}));
  const init = { method: 'POST', body: '{"authorizationCode":"fixture"}' };
  await expect(fetchMailResponse('http://example.test/api/mailbox/accounts', init)).rejects.toThrow();
  expect(native.fetch).not.toHaveBeenCalled();
  await expect(fetchMailResponse('https://example.test/api/mailbox/accounts', init)).rejects.toThrow();
  expect(native.configure).toHaveBeenCalledWith({ followRedirect: false, fileCache: false });
  expect(native.fetch).toHaveBeenCalledTimes(1);
});

it('uses rotated authentication with the same mailbox client and rejects a stale session', async () => {
  native.configure.mockReturnValue({ fetch: native.fetch });
  native.fetch.mockReturnValueOnce(response(401, {})).mockReturnValueOnce(response(200, { accounts: [] }));
  const session = { email: 'user@example.test', baseUrl: 'https://api.example.test', accessToken: 'old',
    refreshToken: 'refresh' };
  const refresh = vi.fn(async () => new Response(JSON.stringify({ accessToken: 'new', refreshToken: 'new-refresh' })));
  vi.stubGlobal('fetch', refresh);
  await activateSession(session, sessionEpoch());
  const client = createNativeMailbox(session);
  await expect(client.accounts()).resolves.toEqual([]);
  expect(native.fetch.mock.calls.map(call => call[2].authorization)).toEqual(['Bearer old', 'Bearer new']);
  expect(refresh.mock.calls).toHaveLength(1);
  expect(session.accessToken).toBe('new');
  await activateSession({ ...session, email: 'other@example.test' }, sessionEpoch());
  await expect(client.accounts()).rejects.toThrow();
  expect(native.fetch).toHaveBeenCalledTimes(2);
});

it('cancels the native mailbox task when its preview leaves the viewport', async () => {
  native.configure.mockReturnValue({ fetch: native.fetch });
  const cancel = vi.fn();
  const task = Object.assign(new Promise<never>(() => {}), { cancel });
  native.fetch.mockReturnValue(task);
  const session = { email: 'reader@example.test', baseUrl: 'https://api.example.test', accessToken: 'test',
    refreshToken: 'refresh' };
  await activateSession(session, sessionEpoch());
  const controller = new AbortController();
  const pending = createNativeMailbox(session).preview('a', 'INBOX', '1.1', controller.signal);
  await vi.waitFor(() => expect(native.fetch).toHaveBeenCalledTimes(1));
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(cancel).toHaveBeenCalledTimes(1);
});
