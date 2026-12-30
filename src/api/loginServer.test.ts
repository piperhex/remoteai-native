import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as storage from 'expo-secure-store';
import { login, logout } from './adminSession';
import { DEFAULT_CLOUD_BASE_URL, loadLoginServer, saveLoginServer } from './loginServer';
import { clearSession } from './sessionStore';

const saved = vi.hoisted(() => new Map<string, string>());
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async (key: string) => saved.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => { saved.set(key, value); }),
  deleteItemAsync: vi.fn(async (key: string) => { saved.delete(key); }),
}));

beforeEach(() => { saved.clear(); vi.clearAllMocks(); });
afterEach(() => { vi.unstubAllGlobals(); });

it('uses the official server until explicitly saved and restores it without pinning a URL', async () => {
  expect(await loadLoginServer()).toBe(DEFAULT_CLOUD_BASE_URL);
  expect(await saveLoginServer('  https://HOST.test:8443/Team///  ')).toBe('https://host.test:8443/Team');
  await clearSession();
  expect(await loadLoginServer()).toBe('https://host.test:8443/Team');
  await saveLoginServer(DEFAULT_CLOUD_BASE_URL + '/');
  expect(await loadLoginServer()).toBe(DEFAULT_CLOUD_BASE_URL);
  expect(saved.size).toBe(0);
});

it('uses the saved URL, including a deployment subpath, for the next sign-in', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 401 }));
  vi.stubGlobal('fetch', fetch);
  await saveLoginServer('http://127.0.0.1:8000/cloud/');
  await expect(login(await loadLoginServer(), 'me@example.test', 'test')).rejects.toMatchObject({ status: 401 });
  expect(fetch).toHaveBeenCalledExactlyOnceWith('http://127.0.0.1:8000/cloud/auth/login',
    expect.objectContaining({ method: 'POST' }));
  expect(await loadLoginServer()).toBe('http://127.0.0.1:8000/cloud');
});

it('keeps the selected deployment after signing out and discards the session', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ accessToken: 'access', refreshToken: 'refresh' }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  const server = await saveLoginServer('https://example.test/Team/');
  const session = await login(server, 'review@example.test', 'test');
  await logout(session);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([server + '/auth/login', server + '/auth/logout']);
  expect(await loadLoginServer()).toBe(server);
  expect([...saved.values()]).toEqual([server]);
});

it.each([
  '', 'example.test', 'http://', 'ftp://host.test', 'https://host.test/a?x', 'https://host.test/#top',
  'https://user:pass@host.test', 'https://ho st.test', 'https://example.test:70000', 'https:///example.test',
])('rejects %j without replacing a valid preference', async input => {
  await saveLoginServer('https://mine.test');
  await expect(saveLoginServer(input)).rejects.toThrow();
  expect(await loadLoginServer()).toBe('https://mine.test');
});

it('recovers from invalid stored values and reports a failed write', async () => {
  vi.mocked(storage.getItemAsync).mockResolvedValueOnce('file:///bad').mockRejectedValueOnce(new Error());
  expect(await loadLoginServer()).toBe(DEFAULT_CLOUD_BASE_URL);
  expect(await loadLoginServer()).toBe(DEFAULT_CLOUD_BASE_URL);
  vi.mocked(storage.setItemAsync).mockRejectedValueOnce(new Error('unavailable'));
  await expect(saveLoginServer('https://mine.test')).rejects.toThrow('unavailable');
  expect(await loadLoginServer()).toBe(DEFAULT_CLOUD_BASE_URL);
});
