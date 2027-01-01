import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';
import { enterBrowserText, prepareBrowserInput } from './browser-test-input-android.mjs';

const run = promisify(execFile);
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to the physical test device.');
const output = process.env.NAVIGATION_TEST_OUTPUT
  ?? fileURLToPath(new URL('../.codex-tmp/bottom-navigation/', import.meta.url));
const app = 'com.codexswitch.mobile.bottomnavigationtest';
const activity = `${app}/com.codexswitch.mobile.MainActivity`;
const port = 18419;
const labels = ['聊天', '浏览器', '账号', '发现', '设置'];
const adb = async (...args) => (await run('adb', ['-s', serial, ...args], {
  timeout: 60_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
})).stdout.trim();
async function nodes() {
  const xml = await hierarchy(adb);
  const entries = [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attribute => [attribute[1], attribute[2]])));
  assert.ok(entries.some(node => node.package === app), 'The isolated test application must remain in front');
  return entries.filter(node => node.package === app);
}
const bounds = node => [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
async function find(label) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const entries = await nodes();
    const node = entries.findLast(entry => entry['content-desc'] === label)
      ?? entries.findLast(entry => entry.text === label);
    if (node) return node;
    await delay(400);
  }
  throw new Error(`Missing native label: ${label}`);
}
async function tap(label, horizontal = 0.5) {
  const [left, top, right, bottom] = bounds(await find(label));
  const x = Math.round(left + (right - left) * horizontal);
  const y = (top + bottom) >> 1;
  console.log(`Tap ${label} at ${x}, ${y}`);
  await adb('shell', 'input', 'tap', String(x), String(y));
  await delay(250);
}
async function screenshot(name) {
  await adb('shell', 'screencap', '-p', '/sdcard/bottom-navigation-screen.png');
  await adb('pull', '/sdcard/bottom-navigation-screen.png', path.join(output, `${name}.png`));
}
async function verifyNavigation(active, snapshot) {
  const entries = snapshot ?? await nodes();
  const tabs = labels.map(label => entries.findLast(entry => entry['content-desc'] === label));
  assert.ok(tabs.every(Boolean), 'All five navigation tabs remain accessible');
  const positions = tabs.map(bounds);
  assert.ok(positions.every(([left, top, , bottom], index) => top === positions[0][1] && bottom === positions[0][3]
    && (!index || left === positions[index - 1][2])), 'Tab targets form a continuous row');
  assert.equal(tabs.find(tab => tab.selected === 'true')?.['content-desc'], active);
  assert.ok(tabs.every(tab => tab.text === ''), 'Navigation labels are accessibility labels only');
  return positions;
}
async function verifyTabLayout(entries) {
  const density = Number((await adb('shell', 'wm', 'density')).match(/\d+/g)?.at(-1)) / 160;
  const [left, top, right, bottom] = bounds(entries[0]);
  const tablet = Math.min(right - left, bottom - top) >= 600 * density;
  const positions = await verifyNavigation('发现', entries);
  const width = (right - left) / positions.length;
  const height = (tablet ? 48 : 44) * density;
  assert.equal(positions[0][0], left);
  assert.equal(positions.at(-1)[2], right);
  for (const [tabLeft, tabTop, tabRight, tabBottom] of positions) {
    assert.ok(Math.abs(tabRight - tabLeft - width) <= 1, 'Each tab occupies an equal share of the row');
    assert.ok(Math.abs(tabBottom - tabTop - height) <= 1, 'Tab height matches the window size');
  }
}
let pageLoads = 0;
const server = createServer((_request, response) => {
  pageLoads++;
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Navigation fixture</title><style>body{margin:0;background:#edf5f2;color:#17372d;font:18px sans-serif}
    header{background:#236b58;color:white;padding:24px}main{padding:24px}input{padding:12px;width:85%;font:inherit}
    </style><header>Navigation fixture</header><main><input aria-label="Draft" value="draft">
    <p>Retained browser page</p></main>`);
});
await mkdir(output, { recursive: true });
await prepareHierarchy({ adb, output });
await prepareBrowserInput({ adb, output });
await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
try {
  await adb('reverse', `tcp:${port}`, `tcp:${port}`);
  await adb('shell', 'pm', 'clear', app);
  await adb('shell', 'am', 'start', '-W', '-S', '-n', activity);
  await find('发现');
  const discovery = await nodes();
  await verifyTabLayout(discovery);
  assert.equal(discovery.filter(node => node['content-desc'] === '浏览器').length, 1,
    'Only the navigation bar exposes the browser entry');
  for (const edge of [0.1, 0.9]) {
    for (const label of labels) {
      await tap(label, edge);
      await verifyNavigation(label);
    }
  }
  await tap('浏览器'); await find('访问地址');
  await tap('访问地址'); await enterBrowserText(adb, `http://127.0.0.1:${port}/page`, app);
  await adb('shell', 'input', 'keyevent', '66'); await find('Navigation fixture');
  await tap('draft'); await enterBrowserText(adb, 'draft-unsaved', app);
  await find('draft-unsaved');
  const loads = pageLoads;
  for (const label of ['账号', '设置', '聊天', '发现']) {
    await tap(label); await verifyNavigation(label);
    assert.ok(!(await adb('shell', 'dumpsys', 'input_method')).includes('mInputShown=true'),
      'Switching away from a webpage dismisses its keyboard');
    await tap('浏览器'); await verifyNavigation('浏览器'); await find('draft-unsaved');
    assert.equal(pageLoads, loads, 'Switching navigation must not reload the browser');
  }
  for (const scale of ['1.0', '1.3']) {
    await tap('发现');
    await adb('shell', 'settings', 'put', 'system', 'font_scale', scale); await delay(1000);
    for (const theme of ['Light', 'Dark']) {
      await tap(theme.toUpperCase()); await verifyNavigation('发现');
      const label = `android-${theme.toLowerCase()}-font-${scale}`;
      await screenshot(`${label}-discovery`);
      await tap('浏览器'); await find('访问地址'); await verifyNavigation('浏览器');
      await screenshot(`${label}-browser`);
      await tap('管理标签页（1）'); await find('搜索标签页'); await verifyNavigation('浏览器');
      await screenshot(`${label}-tabs`);
      await tap('发现'); await verifyNavigation('发现');
    }
  }
  await writeFile(path.join(output, 'result.json'), JSON.stringify({ device: serial,
    physicalDevice: !serial.startsWith('emulator-'),
    labels, pageLoads, retainedDraft: true, fontScales: ['1.0', '1.3'], themes: ['light', 'dark'] }, null, 2));
  console.log('Five icon tabs, retained browser, discovery entry removal and Android visuals passed.');
} catch (error) {
  await screenshot('failure');
  await writeFile(path.join(output, 'failure-ui.json'), JSON.stringify(await nodes(), null, 2));
  throw error;
} finally {
  await adb('shell', 'settings', 'put', 'system', 'font_scale', originalScale);
  await adb('reverse', '--remove', `tcp:${port}`);
  await adb('shell', 'am', 'force-stop', app);
  server.close();
}
