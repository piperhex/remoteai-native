// Build :app:assembleDebug with -I ../scripts/browser-data-fixture.init.gradle -PincognitoFixture.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { prepareBrowserInput, enterBrowserText } from './browser-test-input-android.mjs';

const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to the test device');
const run = promisify(execFile);
const adb = async (...args) => (await run('adb', ['-s', serial, ...args], { windowsHide: true })).stdout.trim();
const app = 'com.codexswitch.mobile.browserincognitotest';
const activity = app + '/com.codexswitch.mobile.MainActivity';
const output = fileURLToPath(new URL('../../../.codex-tmp/browser-incognito/', import.meta.url));
await mkdir(output, { recursive: true });
async function nodes() {
  await adb('shell', 'uiautomator', 'dump', '/data/local/tmp/incognito-ui.xml');
  const xml = await adb('shell', 'cat', '/data/local/tmp/incognito-ui.xml');
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attribute => [attribute[1], attribute[2]])));
}
async function find(label) {
  for (let i = 0; i < 6; i++) {
    const entries = await nodes();
    const node = entries.find(entry => entry['content-desc'] === label || entry.text === label)
      ?? entries.find(entry => entry['content-desc']?.includes(label));
    if (node) return node;
  }
  throw Error('Missing Android UI: ' + label);
}
async function tap(label) {
  const node = await find(label);
  const [l, t, r, b] = node.bounds.match(/\d+/g).map(Number);
  await adb('shell', 'input', 'tap', String((l + r) >> 1), String((t + b) >> 1));
  await delay(250);
  return node;
}
async function checkMenuAnchor(label) {
  const trigger = await tap(label);
  const menu = await find('更多操作');
  const [, , right, bottom] = trigger.bounds.match(/\d+/g).map(Number);
  const [, top, edge] = menu.bounds.match(/\d+/g).map(Number);
  assert.ok(Math.abs(right - edge) <= 3 && Math.abs(bottom - top) <= 3,
    'Menu should open directly below the trigger, aligned to its right edge: ' + trigger.bounds + ' ' + menu.bounds);
}
async function shot(name) {
  const image = await run('adb', ['-s', serial, 'exec-out', 'screencap', '-p'],
    { encoding: 'buffer', windowsHide: true, maxBuffer: 10 * 1024 * 1024 });
  await writeFile(output + name + '.png', image.stdout);
}

async function toolbarBounds(tabCount, incognito) {
  const entries = await nodes();
  const labels = ['浏览器首页', '访问地址', '新标签页', `管理标签页（${tabCount}）`, '设置'];
  const bounds = labels.map(label => {
    const node = entries.find(entry => entry['content-desc'] === label);
    assert.ok(node, 'Missing toolbar control: ' + label);
    return node.bounds;
  });
  const icons = entries.filter(entry => entry['content-desc'] === '无痕模式');
  assert.equal(icons.length, incognito ? 1 : 0);
  assert.ok(!entries.some(entry => entry.text === '无痕模式'));
  if (incognito) {
    const [left, top, right, bottom] = bounds[1].match(/\d+/g).map(Number);
    const [x1, y1, x2, y2] = icons[0].bounds.match(/\d+/g).map(Number);
    assert.ok(x1 > (left + right) / 2 && x2 <= right && y1 >= top && y2 <= bottom,
      'The private indicator must be inside the right side of the address field');
  }
  return bounds;
}

const states = new Map();
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/report') {
    states.set(url.searchParams.get('path'), [url.searchParams.get('cookie'), url.searchParams.get('storage')]);
    res.end(); return;
  }
  const name = url.pathname.split('/').at(-1);
  if (name === 'attachment') {
    if (req.headers['sec-fetch-mode'] === 'cors') states.set(url.pathname, req.headers.cookie);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename=private.txt' });
    res.end('private file'); return;
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>${name}</title>
    <h2>${name}</h2><a href="child" target="_blank">Open child tab</a>
    ${name === 'child' ? '<p><a href="attachment">Download private file</a></p>' : ''}
    <script>fetch('/report?' + new URLSearchParams({path:location.pathname,cookie:document.cookie,
      storage:localStorage.getItem('scope')||''}));
      if (['regular','private'].includes(${JSON.stringify(name)})) {
        document.cookie = 'scope=${name}; path=/';localStorage.setItem('scope', ${JSON.stringify(name)});
      }</script>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const socket = 'tcp:' + port;
async function check(path) {
  for (let i = 0; i < 60 && !states.has(path); i++) await delay(200);
  if (!states.has(path)) {
    await shot('android-load-failure');
    const visible = (await nodes()).map(node => node.text || node['content-desc']).filter(Boolean);
    throw Error('Website did not load: ' + path + ' (' + visible.join(', ') + ')');
  }
  return states.get(path);
}
async function visit(path) {
  await tap('访问地址');
  await enterBrowserText(adb, 'http://127.0.0.1:' + port + path, app);
  await adb('shell', 'input', 'keyevent', '66');
  return check(path);
}
async function newPrivate(prefix) {
  await tap('设置');
  const create = await find('新建无痕标签页'), bookmark = await find('添加书签');
  assert.ok(+create.bounds.match(/\d+/g)[1] < +bookmark.bounds.match(/\d+/g)[1]);
  if (prefix) await shot(prefix + '-settings');
  await tap('新建无痕标签页');
  await find('无痕模式');
}
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
try {
  await prepareBrowserInput({ adb, output });
  await adb('reverse', socket, socket);
  for (const [scale, theme] of [['1.0', 'Light'], ['1.3', 'Dark']]) {
    const prefix = 'android-' + theme.toLowerCase() + '-' + scale;
    await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
    // The package ID belongs exclusively to this fixture.
    await adb('shell', 'pm', 'clear', app);
    await adb('shell', 'am', 'start', '-W', '-n', activity);
    await tap(theme);
    await visit('/' + prefix + '/regular');
    const regularBounds = await toolbarBounds(1, false);
    await tap('新标签页');
    assert.deepEqual(await toolbarBounds(2, false), regularBounds);
    await tap('管理标签页（2）'); await tap('关闭 新标签页'); await tap('返回网页');
    await newPrivate(prefix);
    assert.deepEqual(await visit('/' + prefix + '/private'), ['', '']);
    await tap('Open child tab');
    assert.deepEqual(await check('/' + prefix + '/child'), ['scope=private', 'private']);
    await find('管理标签页（3）'); await find('无痕模式');
    assert.deepEqual(await toolbarBounds(3, true), regularBounds);
    await shot(prefix + '-inherited-private-tab');
    await tap('Download private file');
    assert.equal(await check('/' + prefix + '/attachment'), 'scope=private');
    await tap('管理标签页（3）');
    assert.ok(!(await nodes()).some(node => node['content-desc'] === '无痕模式'));
    await shot(prefix + '-tab-manager');
    await tap('新标签页');
    await tap('新建普通标签页');
    await toolbarBounds(4, false);
    await tap('管理标签页（4）');
    await tap('关闭 新标签页'); await tap('child');
    await checkMenuAnchor('新标签页'); await find('新建普通标签页');
    await shot(prefix + '-new-menu'); await tap('新建无痕标签页');
    await toolbarBounds(4, true);
    await checkMenuAnchor('无痕模式'); await find('关闭无痕模式');
    await shot(prefix + '-exit-menu');
    await adb('shell', 'input', 'keyevent', '4');
    await toolbarBounds(4, true);
    await tap('无痕模式'); await tap('关闭无痕模式');
    await toolbarBounds(3, false);
    await tap('管理标签页（3）'); await tap('child');
    await tap('无痕模式'); await tap('关闭无痕模式');
    await toolbarBounds(2, false);
    await tap('管理标签页（2）'); await tap('private');
    await tap('无痕模式'); await tap('关闭无痕模式');
    await find('管理标签页（1）');
    assert.deepEqual(await visit('/' + prefix + '/regular-check'), ['scope=regular', 'regular']);
    assert.deepEqual(await toolbarBounds(1, false), regularBounds);
    await shot(prefix + '-regular-tab');
    await newPrivate();
    assert.deepEqual(await visit('/' + prefix + '/fresh'), ['', '']);
    await tap('管理标签页（2）'); await tap('关闭 regular-check'); await tap('返回网页');
    await tap('无痕模式'); await tap('关闭无痕模式');
    assert.deepEqual(await toolbarBounds(1, false), regularBounds);
    assert.ok(!(await find('访问地址')).text.includes('/fresh'));
    await newPrivate();
    await adb('shell', 'am', 'start', '-W', '-S', '-n', activity);
    await find('管理标签页（1）');
    await tap('设置'); await tap('历史记录');
    const titles = (await nodes()).map(node => node.text);
    assert.ok(titles.includes('regular-check') && !['private', 'child', 'fresh'].some(title => titles.includes(title)));
    console.log(prefix + ' passed isolation, inheritance, disposal and restoration');
  }
} finally {
  await adb('shell', 'settings', 'put', 'system', 'font_scale', originalScale);
  await adb('reverse', '--remove', socket);
  server.close();
}
