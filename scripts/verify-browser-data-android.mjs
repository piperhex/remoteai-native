import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';

const run = promisify(execFile), serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to a physical test device');
const output = fileURLToPath(new URL('../../../.codex-tmp/browser-data/', import.meta.url));
const app = 'com.codexswitch.mobile.browserdatatest';
const adb = async (...args) => (await run('adb', ['-s', serial, ...args], {
  timeout: 60000, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
})).stdout.trim();
async function nodes() {
  try { await adb('shell', 'uiautomator', 'dump', '/sdcard/browser-data.xml'); }
  catch (error) { if (!error.stdout?.includes('UI hierchary dumped')) throw error; }
  const xml = await adb('shell', 'cat', '/sdcard/browser-data.xml');
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attribute => [attribute[1], attribute[2]])));
}
async function find(label, first = false) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const entries = await nodes();
    const entry = (first ? entries.find(entry => entry['content-desc'] === label) : undefined)
      ?? entries.findLast(entry => entry['content-desc'] === label)
      ?? entries.findLast(entry => entry.text === label)
      ?? entries.findLast(entry => entry['content-desc']?.endsWith(`, ${label}`));
    if (entry) return entry;
    await delay(300);
  }
  throw new Error(`Missing native label: ${label}`);
}
async function tap(label, first = false) {
  await tapNode(await find(label, first));
}
async function tapNode(node) {
  const [left, top, right, bottom] = [...node.bounds.matchAll(/\d+/g)].map(Number);
  await adb('shell', 'input', 'tap', String((left + right) >> 1), String((top + bottom) >> 1));
  await delay(350);
}
async function verifyOverflow(prefix) {
  await tap('Add test accounts'); await tap('Reset form'); await tapField();
  const footer = await find('密码管理');
  const list = (await nodes()).find(node => node.scrollable === 'true' && node.class === 'android.widget.ScrollView');
  assert.ok(list);
  const [left, top, right, bottom] = [...list.bounds.matchAll(/\d+/g)].map(Number);
  const x = String((left + right) >> 1);
  for (let i = 0; i < 6; i++) {
    if ((await nodes()).some(node => node['content-desc'] === 'native-fixture-user')) break;
    await adb('shell', 'input', 'swipe', x, String(bottom - 30), x, String(top + 30), '350');
  }
  await find('native-fixture-user');
  assert.equal((await find('密码管理')).bounds, footer.bounds);
  await shot(`${prefix}-scroll-end`);
  await tap('native-fixture-user'); await find('Filled correctly');
}
async function tapField(password = false) {
  const node = (await nodes()).find(entry => entry.class === 'android.widget.EditText'
    && !entry['content-desc'] && entry.password === String(password));
  assert.ok(node, 'The fixture login field must be visible');
  await tapNode(node);
}
async function shot(name) {
  await adb('shell', 'screencap', '-p', '/sdcard/browser-data.png');
  await adb('pull', '/sdcard/browser-data.png', `${output}/${name}.png`);
}
async function type(label, value) {
  await tap(label); await adb('shell', 'input', 'text', value);
  // Submit the single-line input to dismiss the IME without sending a Back action to its sheet.
  await adb('shell', 'input', 'keyevent', '66');
  await delay(300);
}
const back = async () => { await adb('shell', 'input', 'keyevent', '4'); await delay(400); };

function siteFixture(request, response) {
  const path = new URL(request.url, 'http://127.0.0.1').pathname;
  response.setHeader('Cache-Control', 'no-store');
  if (path === '/sign-in') {
    response.setHeader('Set-Cookie', 'fixture-login=1; Path=/; HttpOnly');
    response.end('ok'); return;
  }
  if (path === '/worker.js') {
    response.setHeader('Content-Type', 'text/javascript');
    response.end('self.addEventListener("install", () => self.skipWaiting());'); return;
  }
  const signedIn = request.headers.cookie?.includes('fixture-login=1') ?? false;
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Website storage test</title>
    <h1>${path === '/retry' ? 'Protocol recovery' : 'Website storage test'}</h1>
    <button id="login">Sign in to test site</button><p id="status" role="status"></p>
    <script>
    let cookie = ${signedIn};
    async function report() {
      const found = [cookie, !!localStorage.fixture, !!sessionStorage.fixture,
        (await indexedDB.databases()).some(db => db.name === 'fixture'),
        await caches.has('fixture'), (await navigator.serviceWorker.getRegistrations()).length > 0];
      document.querySelector('#status').textContent = found.every(Boolean) ? 'Stored login present'
        : found.some(Boolean) ? 'Residual storage ' + found.map(Number).join('') : 'Signed out and storage empty';
    }
    document.querySelector('#login').onclick = async () => {
      cookie = (await fetch('/sign-in', { method: 'POST' })).ok;
      localStorage.fixture = sessionStorage.fixture = 'signed-in';
      await new Promise((resolve, reject) => {
        const request = indexedDB.open('fixture');
        request.onsuccess = () => { request.result.close(); resolve(); };
        request.onerror = reject;
      });
      await caches.open('fixture');
      await navigator.serviceWorker.register('/worker.js');
      await report();
    };
    report();</script>`);
}

async function verifySiteData() {
  const port = 19876;
  const server = createServer(siteFixture);
  await new Promise((resolve, reject) => server.listen(port, '127.0.0.1', resolve).once('error', reject));
  try {
    await adb('reverse', `tcp:${port}`, `tcp:${port}`);
    for (const scale of ['1.0', '1.3']) {
      await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
      await adb('shell', 'pm', 'clear', app);
      await adb('shell', 'am', 'start', '-S', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
      await find('Ready'); await tap('TLS error');
      await find('网页未能加载，请确认服务已启动后刷新。');
      await shot(`android-tls-error-font-${scale}`);
      await tap(`http://127.0.0.1:${port}`); await find('Protocol recovery');
      assert.equal((await find('访问地址')).text, `http://127.0.0.1:${port}/retry`);
      await tap('Site data'); await find('Signed out and storage empty');
      await tap('Sign in to test site'); await find('Stored login present');
      await clearSiteData(); await shot(`android-site-data-deleted-font-${scale}`);
      await back(); await back(); await find('Signed out and storage empty');
      await shot(`android-site-data-signed-out-font-${scale}`);
      await adb('shell', 'am', 'start', '-S', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
      await find('Ready'); await find('Signed out and storage empty');
      console.log(`Passed Android TLS recovery and complete site data deletion at font scale ${scale}`);
    }
  } finally {
    await adb('reverse', '--remove', `tcp:${port}`);
    server.close();
  }
}

async function clearSiteData() {
  await tap('设置'); await tap('历史记录'); await tap('删除浏览数据');
  const cache = (await nodes()).find(node => node['content-desc']?.split(', ').includes('缓存的图片和文件'));
  assert.equal(cache?.checked, 'true');
  await tapNode(cache);
  await tap('删除数据'); await tap('删除数据'); await find('所选数据已删除。');
}

await mkdir(output, { recursive: true });
const scaleBefore = await adb('shell', 'settings', 'get', 'system', 'font_scale');
const results = [];
try {
  if (process.argv.includes('--site-data')) await verifySiteData();
  if (process.argv.includes('--login')) {
    for (const scale of ['1.0', '1.3']) {
      const prefix = `android-login-font-${scale}`;
      await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
      await adb('shell', 'pm', 'clear', app);
      await adb('shell', 'am', 'start', '-S', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
      await find('Ready'); await tap(scale === '1.3' ? 'Dark' : 'Light'); await tap('Login test'); await tap('Sign in');
      await find('保存此网站的密码？'); await shot(`${prefix}-save-prompt`);
      await type('密码库口令', 'browser-test-passphrase'); await tap('解锁密码库');
      await tap('保存'); await tap('Reset form'); await tapField();
      await find('密码管理'); await shot(`${prefix}-suggestions`);
      await tap('密码管理'); await find('搜索网站或用户名'); await shot(`${prefix}-picker-manager`);
      await back(); await tapField();
      await tap('native-fixture-user'); await find('Filled correctly'); await shot(`${prefix}-filled`);
      await adb('shell', 'input', 'keyevent', '3');
      await adb('shell', 'am', 'start', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
      await tap('Reset form'); await tapField(true); await find('密码管理');
      assert.ok(!(await nodes()).some(node => node['content-desc'] === '密码库口令'));
      await tap('native-fixture-user'); await find('Filled correctly');
      await adb('shell', 'am', 'force-stop', app);
      await adb('shell', 'am', 'start', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
      await find('Ready'); await tap(scale === '1.3' ? 'Dark' : 'Light');
      await tap('Login test'); await tap('Reset form'); await tapField();
      await find('密码管理'); await shot(`${prefix}-restart-suggestions`);
      await tap('native-fixture-user'); await find('Filled correctly');
      await verifyOverflow(prefix);
      console.log(`Passed native input suggestions, background and restart at font scale ${scale}`);
    }
    await writeFile(`${output}/android-engine-results.json`, JSON.stringify({ capture: true, save: true,
      fill: true, inputSuggestions: true, backgroundRetained: true, restartRetained: true,
      scales: [1.0, 1.3], nodeCreatedVaultUnlocked: true, physicalDevice: serial }));
    console.log('Native WebView capture, save, fill and cross-platform decryption passed');
  }
  const scales = process.argv.some(arg => ['--login', '--site-data'].includes(arg)) ? []
    : process.env.TEST_FONT_SCALE ? [process.env.TEST_FONT_SCALE] : ['1.0', '1.3'];
  for (const scale of scales) {
    await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
    for (const theme of (process.env.TEST_THEME ? [process.env.TEST_THEME] : ['Light', 'Dark'])) {
      const prefix = `android-${theme.toLowerCase()}-font-${scale}`;
      // Only the isolated fixture package is reset; installed accounts remain untouched.
      await adb('shell', 'pm', 'clear', app);
      await adb('shell', 'am', 'start', '-S', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
      await find('Ready'); await tap(theme); await tap('Browser');
      await tap('设置'); await shot(`${prefix}-settings`);
      await tap('历史记录'); await find('Remote AI 使用指南'); await shot(`${prefix}-history`);
      await type('搜索历史记录', 'Remote'); await find('Remote AI 使用指南');
      assert.ok(!(await nodes()).some(node => node.text === '网页测试页面'));
      await shot(`${prefix}-search`); await back();
      await tap('设置'); await tap('密码管理'); await shot(`${prefix}-passwords-locked`);
      await type('密码库口令', 'browser-test-passphrase'); await tap('解锁密码库');
      await find('demo@example.com'); await shot(`${prefix}-passwords`);
      await tap('编辑密码');
      assert.equal((await find('密码')).password, 'true'); await shot(`${prefix}-password-edit`);
      await tap('保存'); await back();
      await tap('设置'); await tap('历史记录'); await tap('删除此条记录', true);
      assert.equal((await nodes()).filter(node => node['content-desc'] === '删除此条记录').length, 3);
      await tap('删除浏览数据'); await shot(`${prefix}-clear-data`);
      await tap('删除数据'); await shot(`${prefix}-clear-confirm`); await tap('删除数据');
      await find('所选数据已删除。'); await shot(`${prefix}-clear-done`); await back();
      await find('昨天的浏览记录');
      assert.equal((await nodes()).filter(node => node['content-desc'] === '删除此条记录').length, 1);
      await shot(`${prefix}-after-delete`); await back();
      await tap('设置'); await tap('密码管理'); await find('demo@example.com');
      results.push({ prefix, historySearch: true, deleteRange: true, passwordPreserved: true, maskedEditor: true });
      console.log(`Passed ${prefix}`);
    }
  }
  if (results.length) {
    const path = `${output}/android-results.json`;
    const previous = await readFile(path, 'utf8').then(JSON.parse).catch(error => {
      if (error.code === 'ENOENT') return { results: [] };
      throw error;
    });
    const prefixes = new Set(results.map(result => result.prefix));
    const retained = previous.physicalDevice === serial
      ? previous.results.filter(result => !prefixes.has(result.prefix)) : [];
    await writeFile(path, JSON.stringify({ physicalDevice: serial, results: [...retained, ...results] }, null, 2));
  }
} catch (error) {
  await shot('android-failure');
  await writeFile(`${output}/android-failure.json`, JSON.stringify(await nodes(), null, 2)); throw error;
} finally {
  await adb('shell', 'settings', 'put', 'system', 'font_scale', scaleBefore);
  await adb('shell', 'am', 'force-stop', app);
}
