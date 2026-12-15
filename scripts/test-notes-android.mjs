import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';

// The parent's notes-android Playwright suite supplies a real browser peer and an isolated account.
const { ANDROID_SERIAL: serial, NOTES_OUTPUT: output, NOTES_PORT: port,
  NOTES_TITLE: title, NOTES_MARKER: marker } = process.env;
assert.ok(serial && output && title && marker && /^\d+$/.test(port));
const app = 'com.codexswitch.mobile.notestest';
const fixture = 'tcp:18427';
const run = promisify(execFile);
const options = { timeout: 30000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
const label = key => zh['client.notes.' + key];
const adb = async (...args) => {
  if (args[0] === 'shell') args.splice(1, 0, '-n');
  return (await run('adb', ['-s', serial, ...args], options)).stdout.trim();
};

async function foreground() {
  const windows = await adb('shell', 'dumpsys', 'window');
  assert.ok(windows.split('\n').some(line => line.includes('mCurrentFocus=') && line.includes(app)),
    'Stop interacting when the dedicated fixture loses focus.');
}

async function screen() {
  await foreground();
  let xml;
  try { xml = await hierarchy(adb); }
  catch (error) {
    if (error.message !== 'Hierarchy read did not return XML.') throw error;
    xml = await adb('exec-out', 'cat', '/data/local/tmp/local/tmp/chat-live.xml');
    if (!xml.includes('<hierarchy')) throw error;
  }
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => {
    const node = Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(a => [a[1], a[2]]));
    return { text: node.text, label: node['content-desc'], package: node.package,
      type: node.class, bounds: node.bounds.match(/-?\d+/g).map(Number) };
  }).filter(node => node.package === app);
}

async function find(name, partial = false) {
  let items;
  for (let attempt = 0; attempt < 10; attempt++) {
    items = await screen();
    const match = items.findLast(item => !item.type?.endsWith('ScrollView') && [item.text, item.label].some(text =>
      partial ? text?.includes(name) : text === name));
    if (match) return match;
    await delay(300);
  }
  console.error(items.map(row => [row.text?.slice(0, 45), row.label?.slice(0, 45), row.type, row.bounds]));
  throw new Error('Missing control ' + name);
}

async function input(...args) {
  await foreground();
  await adb('shell', 'input', ...args.map(String));
  await delay(420);
}

async function tap(name) {
  const [l, t, r, b] = (await find(name)).bounds;
  await input('tap', (l + r) >> 1, (t + b) >> 1);
}

async function capture(name) {
  await foreground();
  const { stdout } = await run('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], { ...options, encoding: 'buffer' });
  await writeFile(join(output, 'android-' + name + '.png'), stdout);
  console.log('Captured', name);
}

async function state(query) {
  const response = await fetch('http://127.0.0.1:' + port + '/fixture/state?' + query);
  assert.ok(response.ok);
  return response.json();
}

async function launch(theme, scale) {
  await state('theme=' + theme);
  await adb('shell', 'am', 'force-stop', app);
  await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
  await adb('shell', 'am', 'start', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
  await delay(1500);
  await tap(zh['client.discovery.title']);
  await find(label('title'));
  await capture(theme + '-' + scale + '-discovery');
  await tap(label('title'));
  await find(title);
}

async function exercise() {
  await launch('light', '1.0');
  await capture('light-1.0-remote');
  await tap(title);
  await find(marker, true);
  await capture('light-1.0-editor');
  await state('offline');
  await tap(label('refresh'));
  await find(label('offline'));
  const [l, t, r, b] = (await find(marker, true)).bounds;
  await input('tap', (l + r) >> 1, Math.min(t + 42, (t + b) >> 1));
  await input('keyevent', 'KEYCODE_MOVE_END');
  await input('text', 'Weekend');
  await find('Weekend', true);
  if ((await adb('shell', 'dumpsys', 'input_method')).includes('mInputShown=true')) await input('keyevent', '4');
  await capture('light-1.0-offline');
  await input('keyevent', '4');
  await find(label('search'));
  await capture('light-1.0-list');
  await input('keyevent', '4');
  await find(zh['client.discovery.ssh']);
  await launch('dark', '1.3');
  await find(label('offline'));
  await capture('dark-1.3-list');
  await tap(title);
  await find('Weekend', true);
  await capture('dark-1.3-restored');
  await tap(label('back'));
  await state('seed');
  await tap(label('refresh'));
  await find('阅读记录 1');
  await capture('dark-1.3-overflow');
  await scroll('dark-1.3');
  await launch('light', '1.0');
  await scroll('light-1.0');
  await tap(zh['client.discovery.back']);
  await find(zh['client.discovery.ssh']);
}

async function scroll(name) {
  const [, width, height] = [...(await adb('shell', 'wm', 'size')).matchAll(/(\d+)x(\d+)/g)].at(-1);
  for (let i = 0; i < 6; i++) {
    await input('swipe', width >> 1, Math.round(height * .70), width >> 1, Math.round(height * .25), 200);
  }
  await find('阅读记录 28');
  await capture(name + '-end');
}

await mkdir(output, { recursive: true });
assert.ok((await adb('shell', 'pm', 'path', app)).includes('package:'));
assert.notEqual(await adb('shell', 'getprop', 'ro.kernel.qemu'), '1');
assert.ok(!(await adb('reverse', '--list')).includes(fixture));
await prepareHierarchy({ adb, output });
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
await adb('reverse', fixture, 'tcp:' + port);
try {
  await adb('shell', 'pm', 'grant', app, 'android.permission.POST_NOTIFICATIONS');
  await exercise();
} catch (error) {
  await capture('failure').catch(() => {});
  throw error;
} finally {
  await adb('shell', 'am', 'force-stop', app).catch(() => {});
  const reset = originalScale === 'null' ? ['delete', 'system', 'font_scale'] : ['put', 'system', 'font_scale', originalScale];
  await adb('shell', 'settings', ...reset);
  await adb('reverse', '--remove', fixture);
  assert.equal(await adb('shell', 'settings', 'get', 'system', 'font_scale'), originalScale);
}
