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

it('restores the saved pair before navigation, isolates servers and keeps cached pairs offline', async () => {
  const disk = storage();
  const store = new BrowserAgentProfiles(base, disk);
  const fetch = vi.fn().mockResolvedValueOnce(reply([profile])).mockRejectedValueOnce(new Error());
  vi.stubGlobal('fetch', fetch);
  await store.refresh();
  store.select(profile.id);
  const restored = new BrowserAgentProfiles(base + '/', disk);
  expect(restored.snapshot().selected).toBe(profile.id);
  expect(new BrowserAgentProfiles(base + '/other', disk).snapshot().profiles).toEqual([]);
  await restored.refresh();
  expect(restored.snapshot()).toMatchObject({ selected: profile.id, offline: true });
  restored.select('chrome'); restored.select(profile.id);
  expect(restored.snapshot().selected).toBe(profile.id);
});

it('handles edited and deleted active profiles and rejects incomplete or duplicate pairs', async () => {
  const store = new BrowserAgentProfiles(base, storage());
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const refresh = async (profiles: unknown) => { fetch.mockResolvedValueOnce(reply(profiles)); await store.refresh(); };
  await refresh([profile]); store.select(profile.id);
  await refresh([{ ...profile, mobile: 'Mobile/2' }]);
  for (const invalid of [[{ ...profile, desktop: '' }], [profile, profile], [{ ...profile, mobile: 'A\r\nB' }]]) {
    await refresh(invalid);
    expect(store.snapshot()).toMatchObject({ offline: true, selected: profile.id, profiles: [{ mobile: 'Mobile/2' }] });
  }
  await refresh([]);
  expect(store.snapshot()).toMatchObject({ selected: 'system', offline: false });
});

it('uses WebView defaults for new and legacy implicit preferences and remembers subsequent explicit choices', async () => {
  const disk = storage();
  const key = 'remoteai.browser.agents.v1:' + base;
  expect(new BrowserAgentProfiles(base, disk).snapshot().selected).toBe('system');
  for (const selected of ['chrome', 'unknown', 'system', profile.id]) {
    disk.setItemSync(key, JSON.stringify({ selected, profiles: [profile] }));
    expect(new BrowserAgentProfiles(base, disk).snapshot().selected).toBe(selected === profile.id ? profile.id : 'system');
  }
  const store = new BrowserAgentProfiles(base, disk);
  store.select('chrome');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply([])));
  await store.refresh();
  expect(new BrowserAgentProfiles(base, disk).snapshot().selected).toBe('chrome');
});

it('reads the current selection when a pending refresh completes', async () => {
  const store = new BrowserAgentProfiles(base, storage());
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply([profile])));
  const request = store.refresh();
  expect(store.refresh()).toBe(request);
  store.select('system');
  await request;
  expect(store.snapshot().selected).toBe('system');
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
