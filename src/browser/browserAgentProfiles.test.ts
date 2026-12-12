import { afterEach, expect, it, vi } from 'vitest';
import { BrowserAgentProfiles } from './browserAgentProfiles';
import { browserUserAgent } from './browserSiteMode';

const profile = { id: '506a4a59-8cc2-4beb-957d-2b242d69fa90', name: 'Test', mobile: 'Mobile/1', desktop: 'Desktop/1' };
const base = 'https://admin.example';
function storage() {
  const map = new Map<string, string>();
  return { getItemSync: (key: string) => map.get(key) ?? null,
    setItemSync: (key: string, value: string) => { map.set(key, value); } };
}
const reply = (profiles: unknown) => new Response(JSON.stringify({ profiles }));
afterEach(() => vi.unstubAllGlobals());

const account = (owner: string, read = vi.fn<() => Promise<Response>>()) => ({ owner, read, current: () => true });

it('defaults to Chrome until a built-in preference is saved, including while signed out', async () => {
  const disk = storage();
  const user = account('alice');
  user.read.mockResolvedValue(reply([]));
  for (const session of [undefined, user]) {
    const store = new BrowserAgentProfiles(base, disk, session);
    await store.refresh();
    expect(store.snapshot().selected).toBe('chrome');
    store.select('system');
    const restored = new BrowserAgentProfiles(base, disk, session);
    await restored.refresh();
    expect(restored.snapshot().selected).toBe('system');
  }
});

it('keeps a legacy WebView choice until the current preference overrides it', () => {
  const disk = storage();
  disk.setItemSync('remoteai.browser.agents.v1:' + base, JSON.stringify({ version: 1, selected: 'system' }));
  const store = new BrowserAgentProfiles(base, disk);
  expect(store.snapshot().selected).toBe('system');
  store.select('chrome');
  expect(new BrowserAgentProfiles(base, disk).snapshot().selected).toBe('chrome');
});

it('ignores named public caches and never requests managed profiles while signed out', async () => {
  const disk = storage();
  disk.setItemSync('remoteai.browser.agents.v1:' + base, JSON.stringify({ version: 1, selected: profile.id, profiles: [profile] }));
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
  const store = new BrowserAgentProfiles(base, disk);
  await store.refresh(); store.select(profile.id);
  expect(store.snapshot()).toMatchObject({ selected: 'system', profiles: [] });
  expect(fetch).not.toHaveBeenCalled();
  store.select('chrome');
  expect(new BrowserAgentProfiles(base, disk).snapshot().selected).toBe('chrome');
});

it('restores a managed preference only after that account obtains a new authorized catalog', async () => {
  const disk = storage();
  const user = account('alice');
  user.read.mockResolvedValueOnce(reply([profile])).mockResolvedValueOnce(reply([profile]));
  const store = new BrowserAgentProfiles(base, disk, user);
  await store.refresh(); store.select(profile.id);
  const restored = new BrowserAgentProfiles(base, disk, user);
  expect(restored.snapshot()).toMatchObject({ profiles: [], awaitingProfile: true });
  await restored.refresh();
  expect(restored.snapshot().selected).toBe(profile.id);
  expect(new BrowserAgentProfiles(base, disk, account('bob')).snapshot().awaitingProfile).toBe(false);
  const other = new BrowserAgentProfiles(base + '/other', disk, user);
  expect(other.snapshot()).toMatchObject({ profiles: [], selected: 'chrome' });
});

it('drops late results after logout, including responses from the previous login of the same account', async () => {
  const user = account('alice'); let send!: (r: Response) => void;
  user.read.mockReturnValue(new Promise(resolve => { send = resolve; }));
  const store = new BrowserAgentProfiles(base, storage(), user);
  const pending = store.refresh();
  expect(store.refresh()).toBe(pending);
  store.revoke(); send(reply([profile])); await pending;
  expect(store.snapshot()).toMatchObject({ profiles: [], selected: 'chrome' });
});

it('keeps a live authorized catalog on a network failure and removes it on denial or deletion', async () => {
  const user = account('alice');
  const store = new BrowserAgentProfiles(base, storage(), user);
  user.read.mockResolvedValueOnce(reply([profile])).mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(reply([profile, profile])).mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(reply([]));
  await store.refresh(); store.select(profile.id); await store.refresh();
  expect(store.snapshot()).toMatchObject({ selected: profile.id, offline: true });
  await store.refresh(); expect(store.snapshot().profiles).toHaveLength(1);
  await store.refresh(); expect(store.snapshot()).toMatchObject({ profiles: [], selected: 'system', offline: false });
  await store.refresh(); expect(store.snapshot().selected).toBe('system');
});

it('rejects malformed device metrics before they reach the page', async () => {
  const user = account('alice');
  const store = new BrowserAgentProfiles(base, storage(), user);
  user.read.mockResolvedValueOnce(reply([{ ...profile, environment: { mobile: {
    viewport: { width: '390', height: 844 },
  } } }]));
  await store.refresh();
  expect(store.snapshot()).toMatchObject({ profiles: [], selected: 'chrome', offline: true });
});

it('uses the exact selected mobile and desktop headers, including on iPad', () => {
  const android = { ios: false, tablet: false, osVersion: '35', systemAgent: 'Chrome/131.2.3.4' };
  const ipad = { ios: true, tablet: true, osVersion: '18.6' };
  for (const device of [android, ipad]) {
    expect(browserUserAgent(profile.id, profile, false, device)).toBe(profile.mobile);
    expect(browserUserAgent(profile.id, profile, true, device)).toBe(profile.desktop);
    expect(browserUserAgent('system', undefined, false, device)).toBeUndefined();
  }
  expect(browserUserAgent('chrome', undefined, false, android)).toContain('Chrome/131.0.0.0 Mobile');
  expect(browserUserAgent('chrome', undefined, false, ipad)).toMatch(/iPad; CPU OS 18_6.*CriOS\/.*Mobile/);
  expect(browserUserAgent('chrome', undefined, true, ipad)).toMatch(/Macintosh.*Chrome\/.* Safari\//);
});
