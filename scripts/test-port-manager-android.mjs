import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';

// Build scripts/port-manager-fixture.init.gradle, then install the isolated test APK on an available device.
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to an available Android test device');
const app = 'com.codexswitch.mobile.portmanagertest';
const output = fileURLToPath(new URL('../.codex-tmp/port-list/', import.meta.url));
const run = promisify(execFile);
const options = { timeout: 30_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
const adb = async (...args) => (await run('adb', ['-s', serial, ...args], options)).stdout.trim();
const label = key => zh['client.portManager.' + key];
let mode;

async function foreground() {
  const windows = await adb('shell', 'dumpsys', 'window');
  assert.ok(windows.split('\n').some(line => line.includes('mCurrentFocus=') && line.includes(app)),
    'Refusing to interact with another application');
}

async function shot(state) {
  await delay(330);
  await foreground();
  const { stdout } = await run('adb', ['-s', serial, 'exec-out', 'screencap', '-p'],
    { ...options, encoding: 'buffer' });
  await writeFile(path.join(output, `android-${mode}-${state}.png`), stdout);
}

async function nodes() {
  const xml = await hierarchy(adb);
  await writeFile(path.join(output, 'latest.xml'), xml);
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => {
    const node = Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
    node.rect = [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
    return node;
  });
}

const matches = (item, text) => item.text === text || item['content-desc'] === text;
async function find(text) {
  for (let i = 0; i < 8; i++) {
    const matching = (await nodes()).filter(node => matches(node, text));
    const found = matching.find(node => node.clickable === 'true') ?? matching[0];
    if (found) return found;
    await delay(250);
  }
  throw new Error('Missing ' + text);
}

async function tap(text) {
  const { rect: [left, top, right, bottom] } = await find(text);
  await foreground();
  await adb('shell', 'input', 'tap', String((left + right) >> 1), String((top + bottom) >> 1));
  await delay(250);
}

async function back() {
  await foreground();
  await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await delay(300);
}

async function verifyScroll() {
  const list = (await nodes()).find(item => item.scrollable === 'true');
  assert.ok(list, 'The unfiltered list should scroll');
  const [left, top, right, bottom] = list.rect;
  const x = String((left + right) >> 1);
  for (let i = 0; i < 6; i++) {
    await foreground();
    await adb('shell', 'input', 'swipe', x, String(bottom - 60), x, String(top + 60), '250');
    await delay(550);
    if ((await nodes()).some(node => matches(node, '端口 65535'))) return shot('last');
  }
  throw new Error('Last port was unreachable');
}

async function verifyFilters() {
  const port = '端口 3000';
  const end = '结束 node.exe（PID 9452）';
  await find(label('title'));
  await shot('discover');
  await tap(label('title'));
  await find(port);
  await find(label('protected'));
  await find(label('owner'));
  await find(label('portNumber'));
  const entries = await nodes();
  assert.equal(entries.filter(node => matches(node, port)).length, 2);
  assert.ok(!entries.some(node => matches(node, label('collapse'))));
  await shot('list');
  await verifyScroll();
  await tap('UDP');
  await find('端口数 4');
  await shot('udp');
  await tap(label('all'));
  await tap(label('search'));
  await foreground();
  await adb('shell', 'input', 'text', '3000');
  await delay(500);
  if (/mInputShown=true|isInputViewShown=true/.test(await adb('shell', 'dumpsys', 'input_method'))) await back();
  await find('端口数 1');
  await find(end);
  await shot('search');
  return end;
}

async function verifyList() {
  const end = await verifyFilters();
  await tap(end);
  await find(label('confirm'));
  await shot('confirm');
  await tap(label('cancel'));
  await tap(end);
  await tap(label('end'));
  await find('已结束 node.exe（PID 9452）');
  await find('relay.exe');
  assert.ok(!(await nodes()).some(item => matches(item, end)));
  await shot('ended');
  await back();
  await find('端口数 16');
  await tap(label('refresh'));
  await tap(zh['client.settings.chooseAComputer']);
  await find('Laptop');
  await shot('choose');
  await tap('Laptop');
  await find(label('update'));
  await shot('legacy');
  await tap(zh['client.discovery.back']);
  await find(zh['client.discovery.twoFactor']);
  await tap(label('title'));
  await find(label('update'));
  await back();
  await find(zh['client.discovery.twoFactor']);
  await shot('back');
}

await mkdir(output, { recursive: true });
await prepareHierarchy({ adb, output });
const original = await adb('shell', 'settings', 'get', 'system', 'font_scale');
try {
  for (const scale of ['1.0', '1.3']) {
    mode = (scale === '1.0' ? 'light-' : 'dark-') + scale;
    await adb('shell', 'am', 'force-stop', app);
    await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
    await delay(500);
    await adb('shell', 'am', 'start', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
    await verifyList();
    console.log('Verified', mode);
  }
} catch (error) {
  await shot('failure').catch(() => {});
  throw error;
} finally {
  await adb('shell', 'am', 'force-stop', app);
  await adb('shell', 'settings', 'put', 'system', 'font_scale', original);
}
