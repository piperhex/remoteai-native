import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { checkFiles, serveMaps } from './mind-map-files-android.mjs';
import { checkExchange } from './mind-map-exchange-android.mjs';
import { checkBranchDrag } from './mind-map-drag-android.mjs';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';

// Install the APK built with scripts/mind-map-fixture.init.gradle. No production account or service is used.
const imagePort = Number(process.env.MIND_MAP_IMAGE_PORT || 0);
assert.ok(Number.isInteger(imagePort) && imagePort >= 0 && imagePort <= 65535);
const exchangeTest = process.env.MIND_MAP_EXCHANGE_ONLY === '1';
const fileTest = process.env.MIND_MAP_FILES_ONLY === '1' || exchangeTest;
const dragTest = process.env.MIND_MAP_DRAG_ONLY === '1';
assert.ok(!dragTest || (!imagePort && !fileTest), 'Run the drag fixture separately');
const imageApp = imagePort ? 'com.codexswitch.mobile.mindmapimagetest' : 'com.codexswitch.mobile.mindmaptest';
const app = fileTest ? 'com.codexswitch.mobile.mindmapfilestest' : imageApp;
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Choose a test device with ANDROID_SERIAL');
const port = 18427;
const output = process.env.MIND_MAP_OUTPUT || fileURLToPath(new URL('../.codex-tmp/mind-map', import.meta.url));
const run = promisify(execFile);
const adbOptions = { timeout: 30000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
const adb = async (...args) => {
  const probe = args[0] === 'exec-out' || args[0] === 'shell' &&
    ['dumpsys', 'uiautomator', 'getprop', 'wm', 'id'].includes(args[1]) ||
    args[0] === 'shell' && ['settings get', 'pm path', 'content query'].includes(args.slice(1, 3).join(' '));
  if (args[0] === 'shell') args.splice(1, 0, '-n');
  const execute = () => run('adb', ['-s', serial, ...args], adbOptions);
  // Never replay an input gesture or file operation if the local adb server briefly stops responding.
  const response = await execute().catch(async error => {
    if (!probe || !error.stderr?.includes('cannot connect to daemon')) throw error;
    await delay(800);
    return execute();
  });
  return response.stdout.trim();
};
const label = key => zh['client.mindMap.' + key];

let theme = 'light', revision = 0, document = null;
const limits = { mindMapRequestMaxKiB: 1024, mindMapNodeLimit: 6000,
  mindMapAttachmentLimit: 512, mindMapAttachmentMaxMiB: 32 };
let limitReads = 0;
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  const routes = {
    '/sync/mind-map/limits': limits,
    '/fixture/config': { theme }, '/sync/accounts/summary': { accounts: [] },
    '/devices': { devices: [] }, '/devices/providers': { providers: [] },
    '/auth/me': { id: 'discovery', email: 'discovery@example.test', role: 'user' },
    '/api/mailbox/providers': { providers: [] }, '/api/mailbox/accounts': { accounts: [] },
  };
  if (path === '/sync/mind-map/limits') limitReads++;
  if ((fileTest || dragTest) && path.startsWith('/api/v1/mind-maps')) routes[path] = await serveMaps(req, path);
  if (path === '/sync/mind-map') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (body.document) {
      document = body.document;
      revision = body.revision + 1;
    }
    routes[path] = { document, revision: Math.max(revision, body.revision), conflict: false, replicas: {} };
  }
  res.writeHead(path in routes ? 200 : 503, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(routes[path] ?? {}));
});

async function foreground(expected = app) {
  const windows = await adb('shell', 'dumpsys', 'window');
  assert.ok(windows.split('\n').some(line => line.includes('mCurrentFocus=') && line.includes(expected)),
    'The dedicated fixture has lost focus. Stop before interacting with other apps.');
}

async function readHierarchy() {
  try { return await hierarchy(adb); }
  catch (error) {
    // Some Android 15 images resolve UiAutomator's hierarchy path from /data/local/tmp.
    if (!dragTest || error.message !== 'Hierarchy read did not return XML.') throw error;
    const xml = await adb('exec-out', 'cat', '/data/local/tmp/local/tmp/chat-live.xml');
    if (!xml.includes('<hierarchy')) throw error;
    return xml;
  }
}

async function screen(expected = app) {
  await foreground(expected);
  const xml = await readHierarchy();
  const rows = [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => {
    const item = Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(a => [a[1], a[2]]));
    return { text: item.text || item['content-desc'], id: item['resource-id'], enabled: item.enabled === 'true',
      package: item.package, bounds: item.bounds.match(/-?\d+/g).map(Number) };
  });
  return rows.filter(item => item.package === expected && (item.text || item.id));
}

async function find(name, retries = 8) {
  let controls = [];
  for (let attempt = 0; attempt < retries; attempt++) {
    controls = await screen();
    const match = controls.findLast(item => item.text === name || item.id === name);
    if (match) return match;
    await delay(280);
  }
  console.error(controls.map(row => [row.text.slice(0, 42), row.id, row.bounds]));
  throw new Error('Missing control ' + name);
}

async function tap(name, long = false) {
  const node = await find(name);
  const [l, t, r, b] = node.bounds;
  const position = [String((l + r) >> 1), String((t + b) >> 1)];
  await foreground();
  if (long) await adb('shell', 'input', 'swipe', ...position, ...position, '710');
  else await adb('shell', 'input', 'tap', ...position);
  await delay(400);
}

async function capture(name) {
  await foreground();
  const { stdout } = await run('adb', ['-s', serial, 'exec-out', 'screencap', '-p'],
    { ...adbOptions, encoding: 'buffer' });
  await writeFile(join(output, name + '.png'), stdout);
  console.log('Captured', name);
}

async function readPixels() {
  await foreground();
  const { stdout } = await run('adb', ['-s', serial, 'exec-out', 'screencap'],
    { ...adbOptions, encoding: 'buffer', maxBuffer: 48 * 1024 * 1024 });
  const width = stdout.readUInt32LE(0), height = stdout.readUInt32LE(4);
  assert.ok([1, 2].includes(stdout.readUInt32LE(8)), 'Expected RGBA or RGBX pixels');
  const pixels = stdout.subarray(-width * height * 4);
  return { width, height, color: (x, y) => pixels.readUIntBE((y * width + x) * 4, 3) };
}

async function launch() {
  await adb('shell', 'am', 'force-stop', app);
  await adb('shell', 'am', 'start', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
  await delay(1400);
  await tap(zh['client.discovery.title']);
  await tap(label('title'));
  await find(label('library'));
  await delay(480);
}

async function enter() {
  const before = limitReads;
  await launch();
  const visible = await screen();
  if (imagePort) await tap(label('title'));
  else if (visible.some(item => item.text === label('defaultFile'))) await tap(label('defaultFile'));
  else {
    await tap(label('newFrom'));
    await tap(label('createFile'));
  }
  await find(label('newSheet'));
  if (imagePort) return;
  for (let attempt = 0; attempt < 20 && before === limitReads; attempt++) await delay(100);
  assert.equal(limitReads, before + 1);
}

async function imageState() {
  const response = await fetch('http://127.0.0.1:' + imagePort + '/fixture/image?theme=' + theme);
  assert.ok(response.ok);
  return response.json();
}

async function panFromRoot(name) {
  const [l, t, r, b] = (await find(label('root'))).bounds;
  const x = (l + r) >> 1, y = (t + b) >> 1;
  await capture(name + '-before');
  await foreground();
  await adb('shell', 'input', 'swipe', ...[x, y, x + 85, y + 190].map(String), '450');
  await delay(350);
  await capture(name + '-after');
  await tap('fit');
}

async function previewGestures(name) {
  const [l, t, r, b] = (await find('discovery.png')).bounds;
  await foreground();
  const result = await adb('shell', 'uiautomator', 'runtest', '/system/framework/android.test.base.jar',
    '/data/local/tmp/chat-hierarchy.jar', '-c', 'dev.codexswitch.testing.ImageGestureTest',
    '-e', 'label', 'discovery.png', '-e', 'direction', 'out', '-e', 'capture', 'host');
  assert.ok(result.includes('OK (1 test)'), result);
  await find(zh['client.mobile.saveImageToPhotos']);
  await capture(name + '-preview-out');
  // A swipe starting at a screen edge is the Android back gesture.
  const x = (l + r) >> 1, y = (t + b) >> 1, delta = (r - l) >> 3;
  await foreground();
  await adb('shell', 'input', 'swipe', ...[x + delta, y, x - delta, y].map(String), '450');
  await find(zh['client.mobile.saveImageToPhotos']);
  await capture(name + '-preview-pan');
  await foreground();
  if (theme === 'light') await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  else await adb('shell', 'input', 'tap', String(x), String(y));
  await find(label('root'));
}

async function imagePreview(name) {
  await imageState();
  await enter();
  await find('discovery.png');
  await find(label('synced'));
  await panFromRoot(name);
  await tap('discovery.png');
  await capture(name + '-selected');
  const before = await imageState();
  assert.equal(before.original, theme === 'dark');
  assert.equal(before.requests, theme === 'dark' ? 2 : 1);
  const [l, t, r, b] = (await find('discovery.png')).bounds;
  const point = [String((l + r) >> 1), String((t + b) >> 1)];
  await foreground();
  await adb('shell', 'input', 'tap', ...point);
  await adb('shell', 'input', 'tap', ...point);
  await find(zh['client.mobile.saveImageToPhotos']);
  for (let step = 0; step < 100 && !(await imageState()).original; step++) await delay(200);
  assert.deepEqual(await imageState(), { original: true, requests: 2 });
  await delay(800);
  const entries = await screen();
  assert.ok(!entries.some(entry => entry.text === zh['client.shared.couldNotLoadFullImage']));
  await capture(name + '-preview');
  await previewGestures(name);
  await tap('discovery.png', true);
  await find(zh['client.shared.viewImage']);
  await find(zh['client.lounge.removeImage']);
  await capture(name + '-image-menu');
}

async function verifyLimitRefresh(name) {
  limits.mindMapNodeLimit = 1;
  await enter();
  const reads = limitReads;
  await tap(label('newSheet'));
  await tap(label('logic'));
  await find(label('tooLarge'));
  await capture(name + '-limited');
  assert.equal(limitReads, reads);
  limits.mindMapNodeLimit = 6000;
  await tap(label('backToFiles'));
  await tap(label('defaultFile'));
  await find(label('synced'));
  assert.equal(limitReads, reads + 1);
  await find(label('branchName').replace('{n}', '1'));
  await capture(name + '-resumed');
}

async function scrollPanel(name) {
  const size = await adb('shell', 'wm', 'size');
  const [width, height] = size.match(/(\d+)x(\d+)/g).at(-1).split('x').map(Number);
  const x = String(Math.round(width * .26));
  for (let step = 0; step < 7; step++) {
    await foreground();
    await adb('shell', 'input', 'swipe', x, String(Math.round(height * .84)),
      x, String(Math.round(height * .59)), '290');
    await delay(650);
    const reset = (await screen()).find(item => item.text === label('reset'));
    const [left, top, right, bottom] = reset?.bounds || [0, 0, 0, 0];
    // WebView exposes offscreen controls with zero-height bounds at its lower edge.
    if (step >= 2 && right - left > width / 2 && bottom - top > height * .028
      && top > height * .45 && bottom <= height * .96) {
      await capture(name + '-scrolled');
      return;
    }
  }
  throw new Error('The canvas options did not scroll to the last action');
}

async function addTopic(name) {
  await tap('add');
  await foreground();
  await adb('shell', 'input', 'text', 'RemoteAI');
  await foreground();
  await adb('shell', 'input', 'keyevent', 'KEYCODE_ENTER');
  await find('RemoteAI');
  await find(label('synced'));
  assert.ok(JSON.stringify(document).includes('RemoteAI'));
  await capture(name + '-edited');
}

async function sheetActions(name) {
  await tap(label('sheetMenu'));
  const paste = await find(label('pasteSheet'));
  assert.equal(paste.enabled, false);
  await capture(name + '-sheets');
  await tap(label('saveSheetAs'));
  await find(label('sheetExportHint'));
  await capture(name + '-sheet-export');
  await tap(label('cancel'));
  await tap(label('sheetMenu'));
  await tap(label('copySheet'));
  await tap(label('sheetMenu'));
  assert.ok((await find(label('pasteSheet'))).enabled);
  await tap(label('pasteSheet'));
  await find(label('synced'));
  await tap(label('undo'));
  await tap(label('sheetMenu'));
  await tap(label('duplicate'));
  await find(label('synced'));
  await tap(label('undo'));
}

async function exercise(scale) {
  const name = 'android-' + theme + '-' + scale;
  await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
  await delay(700);
  assert.equal(Number(await adb('shell', 'settings', 'get', 'system', 'font_scale')), Number(scale));
  if (fileTest || dragTest) {
    const controls = { adb, capture, find, foreground, label, launch, screen, tap };
    if (exchangeTest) return checkExchange({ ...controls, app }, name);
    if (dragTest) return checkBranchDrag({ ...controls, readPixels }, name);
    return checkFiles(controls, name, theme === 'dark');
  }
  if (imagePort) return imagePreview(name);
  if (process.env.MIND_MAP_LIMITS_ONLY) return verifyLimitRefresh(name);
  await enter();
  await capture(name + '-entry');
  await tap(label('newSheet'));
  await tap(label('logic'));
  const topic = label('branchName').replace('{n}', '1');
  await find(topic);
  await capture(name + '-logic');
  await tap(topic, true);
  await find(label('note'));
  await capture(name + '-long-press');
  await tap(label('task'));
  await find(label('progress'));
  await find(label('assignee'));
  await capture(name + '-task');
  await tap(label('cancel'));
  await tap('inspector');
  await tap(label('canvas'));
  await find(label('direction'));
  await capture(name + '-canvas');
  await scrollPanel(name);
  await tap(label('close'));
  await sheetActions(name);
  await find(topic);
  await find(label('synced'));
  assert.equal(document?.id, 'remoteai_workbook_v2');
  await addTopic(name);
  await tap(label('backToFiles'));
  await find(label('library'));
  await tap(zh['client.discovery.back']);
  await find(label('title'));
  await capture(name + '-back');
  await enter();
  await find(topic);
  await find('RemoteAI');
  await capture(name + '-restored');
  await verifyLimitRefresh(name);
}

await mkdir(output, { recursive: true });
assert.ok((await adb('shell', 'pm', 'path', app)).includes('package:'), 'Install the isolated fixture APK');
if (!dragTest) assert.equal(await adb('shell', 'getprop', 'ro.kernel.qemu') === '1', false);
assert.ok(!(await adb('reverse', '--list')).includes('tcp:' + port), 'Fixture port is already in use');
await prepareHierarchy({ adb, output });
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
if (!imagePort) await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
try {
  await adb('reverse', 'tcp:' + port, 'tcp:' + (imagePort || port));
  await adb('shell', 'pm', 'grant', app, 'android.permission.POST_NOTIFICATIONS');
  await exercise('1.0');
  theme = 'dark';
  await exercise('1.3');
} catch (error) {
  await capture('android-failure').catch(() => {});
  throw error;
} finally {
  await adb('shell', 'am', 'force-stop', app).catch(() => {});
  const reset = originalScale === 'null'
    ? ['delete', 'system', 'font_scale'] : ['put', 'system', 'font_scale', originalScale];
  await adb('shell', 'settings', ...reset);
  await adb('reverse', '--remove', 'tcp:' + port);
  if (!imagePort) server.close();
  assert.equal(await adb('shell', 'settings', 'get', 'system', 'font_scale'), originalScale);
}
