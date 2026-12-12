import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

const port = 18467;
const profile = { id: '00000000-0000-4000-8000-000000000001', name: '移动兼容性测试',
  mobile: 'RemoteAI-Mobile/1.0', desktop: 'RemoteAI-Desktop/1.0', environment: { storage: 'isolated', language: 'en-GB', proxy: 'http://127.0.0.1:18467' } };
const overflow = Array.from({ length: 29 }, (_, i) => ({ ...profile,
  id: '00000000-0000-4000-8000-' + String(i + 2).padStart(12, '0'), name: '设备 ' + (i + 2) }));

function createFixture(state) {
  return createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.url.startsWith('http://profile-probe.test/')) {
      state.proxied.push(req.headers['user-agent']); res.writeHead(204); res.end(); return;
    }
    if (req.url.startsWith('/storage?')) {
      state.stores.push(Object.fromEntries(new URL(req.url, 'http://fixture').searchParams));
      res.writeHead(204); res.end(); return;
    }
    if (req.url === '/browser-profiles') {
      if (req.headers.authorization !== 'Bearer fixture-member') { res.writeHead(401); res.end(); return; }
      res.writeHead(state.offline ? 503 : 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ revision: 1, profiles: state.profiles }));
    } else if (req.url === '/') {
      const agent = req.headers['user-agent'];
      state.requests.push(agent);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      const escaped = agent.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
      res.end('<title>Profile test</title><meta name="viewport" content="width=device-width">'
        + '<h1>HTTP User-Agent</h1><p>' + escaped + '</p><script>'
        + 'const managed = navigator.userAgent.startsWith("RemoteAI-");'
        + 'fetch("/storage?" + new URLSearchParams({agent:navigator.userAgent, previous:localStorage.seen || ""}));'
        + 'localStorage.seen = managed ? "managed" : "default";'
        + 'if(managed) new Image().src="http://profile-probe.test/image";</script>');
    } else { res.writeHead(404); res.end(); }
  });
}

async function scrollToLast({ nodes, adb }, last) {
  for (let i = 0; i < 12; i++) {
    const tree = await nodes();
    if (tree.some(n => n['content-desc'] === last)) return;
    const scroll = tree.find(n => n.scrollable === 'true' && n['content-desc'] === '全局浏览器配置')
      ?? tree.findLast(n => n.scrollable === 'true');
    assert.ok(scroll);
    const [l, t, r, b] = scroll.bounds.match(/\d+/g).map(Number);
    const x = String((l + r) >> 1);
    await adb('shell', 'input', 'swipe', x, String(b - 24), x, String(t + 24), '350');
  }
  assert.fail('Could not reach the last profile');
}

async function verifyList(driver, picker) {
  const { adb, tap, find, screenshot, back } = driver;
  for (const scale of ['1.0', '1.3']) for (const theme of ['Light', 'Dark']) {
    await tap('Return to fixture'); await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
    await tap(theme);
    // Some devices recreate the fixture activity on a font-scale change.
    if ((await driver.nodes()).some(n => n.text === 'Sign in fixture')) await tap('Sign in fixture');
    await tap('浏览器'); await picker(); await find(profile.name);
    const suffix = 'ua-android-' + theme.toLowerCase() + '-' + scale + '-list';
    await screenshot(suffix);
    const last = overflow.at(-1).name;
    await scrollToLast(driver, last);
    await tap(last); await screenshot(suffix + '-end'); await back();
  }
}

export async function verifyBrowserAgents(driver) {
  const { adb, tap, find, screenshot, back, activity } = driver;
  const state = { profiles: [profile], offline: false, requests: [], proxied: [], stores: [] };
  const server = createFixture(state);
  const picker = async () => { await tap('设置'); await tap('全局浏览器配置'); };
  const verify = async expected => {
    for (let i = 0; i < 40 && !expected.test(state.requests.at(-1) ?? ''); i++) await delay(150);
    assert.match(state.requests.at(-1) ?? '', expected);
  };
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  const forwarded = [];
  try {
    // The existing fixture bookmark points at device port 18406.
    for (const devicePort of [port, 18406]) {
      await adb('reverse', '--no-rebind', 'tcp:' + devicePort, 'tcp:' + port);
      forwarded.push('tcp:' + devicePort);
    }
    await tap('浏览器'); await tap('PC bookmark'); await find('HTTP User-Agent');
    const chrome = /Android.*Chrome\/\d+\.0\.0\.0 Mobile Safari/;
    assert.match(state.requests.at(-1), chrome);
    await picker(); assert.equal((await find('Chrome（推荐）')).checked, 'true');
    await screenshot('profile-android-default');
    assert.ok(!(await driver.nodes()).some(n => n['content-desc'] === profile.name));
    await tap('WebView 默认'); await verify(/; wv\).*Chrome\/.*Mobile/);
    const nativeAgent = state.requests.at(-1);
    await back(); await tap('Return to fixture'); await tap('Sign in fixture'); await tap('浏览器'); await picker();
    await find(profile.name);
    assert.equal((await find('Chrome（推荐）')).checked, 'true');
    await verify(chrome);
    await back(); await tap('新标签页'); await picker();
    assert.equal((await find('Chrome（推荐）')).checked, 'true');
    await tap(profile.name); await screenshot('ua-android-light-1.0'); await back();
    await tap('管理标签页（2）'); await tap('Profile test');
    await verify(/^RemoteAI-Mobile\/1.0$/);
    for (let i = 0; i < 40 && !state.proxied.length; i++) await delay(150);
    assert.ok(state.proxied.includes(profile.mobile), 'The selected HTTP proxy received a page subresource');
    assert.equal(state.stores.find(s => s.agent === profile.mobile)?.previous, '', 'Default storage stayed separate');
    await tap('设置'); await tap('桌面版网站'); await verify(/^RemoteAI-Desktop\/1.0$/);
    await back(); await screenshot('ua-android-desktop-request'); await tap('设置');
    await tap('桌面版网站'); await verify(/^RemoteAI-Mobile\/1.0$/); await back();
    await screenshot('ua-android-mobile-request');
    await tap('Return to fixture'); await tap('Sign out fixture'); await tap('浏览器');
    await verify(/; wv\).*Chrome\/.*Mobile/);
    await picker(); assert.ok(!(await driver.nodes()).some(n => n['content-desc'] === profile.name)); await back();
    await tap('Return to fixture'); await tap('Sign in fixture'); await tap('浏览器'); await picker();
    await tap(profile.name); await back(); await verify(/^RemoteAI-Mobile\/1.0$/);
    state.offline = true; state.requests.length = 0;
    await adb('shell', 'am', 'start', '-S', '-n', activity); await tap('浏览器');
    await verify(/; wv\).*Chrome\/.*Mobile/);
    await picker(); assert.ok(!(await driver.nodes()).some(n => n['content-desc'] === profile.name)); await back();
    await tap('Return to fixture'); await tap('Sign in fixture'); await tap('浏览器'); await picker();
    await find('无法刷新配置，请检查网络后重试。'); await tap('WebView 默认'); await back();
    state.offline = false; await picker(); await tap(profile.name); await back();
    state.profiles = []; await picker(); await verify(/; wv\).*Chrome\/.*Mobile/);
    assert.equal(state.requests.at(-1), nativeAgent); await back();
    state.profiles = [profile, ...overflow];
    await verifyList(driver, picker);
    console.log('Verified actual mobile/desktop requests, offline restart, fallback, and accessible scrolling.');
  } finally {
    server.close();
    for (const target of forwarded) await adb('reverse', '--remove', target);
  }
}
