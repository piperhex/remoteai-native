import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';

// Install the isolated APK built with app-badge-fixture.init.gradle first.
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to a physical test device.');
const app = 'com.codexswitch.mobile.appbadgetest';
const output = fileURLToPath(new URL('../.codex-tmp/app-badge/', import.meta.url));
const run = promisify(execFile);
const adb = async (...args) => (await run('adb', ['-s', serial, ...args], {
  timeout: 30_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024,
})).stdout.trim();
const evidence = [];

async function tap(label) {
  const xml = await hierarchy(adb);
  assert.ok(xml.includes(`package="${app}"`), 'Only interact with the isolated fixture.');
  const node = [...xml.matchAll(/<node\b[^>]*>/g)].find(([value]) => value.includes(`text="${label}"`));
  assert.ok(node, `Missing control: ${label}`);
  const [, left, top, right, bottom] = node[0].match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  await adb('shell', 'input', 'tap', String((Number(left) + Number(right)) >> 1),
    String((Number(top) + Number(bottom)) >> 1));
}

async function notifications() {
  const dump = await adb('shell', 'dumpsys', 'notification', '--noredact');
  const records = dump.split(/(?=\n\s+NotificationRecord\()/).filter(value =>
    value.trimStart().startsWith('NotificationRecord(') && value.split('\n')[1]?.includes(`pkg=${app} `));
  const badge = records.find(value => value.includes('id=7305 tag=null'));
  return { count: badge ? Number(badge.match(/\bnumber=(\d+)/)?.[1]) : 0,
    other: records.some(value => value.includes('tag=fixture-download ')) };
}

async function verify(count, state) {
  let result;
  for (let attempt = 0; attempt < 30; attempt++) {
    result = await notifications();
    if (result.count === count && result.other) break;
    await delay(200);
  }
  assert.deepEqual(result, { count, other: true }, `${state}: badge count and unrelated notification`);
  evidence.push({ state, ...result });
  console.log(`${state}: badge=${count}, unrelated notification retained`);
}

async function screenshot(name) {
  const { stdout } = await run('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], {
    encoding: 'buffer', windowsHide: true, maxBuffer: 16 * 1024 * 1024,
  });
  await writeFile(path.join(output, `${name}.png`), stdout);
}

async function launcher(name) {
  await adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
  await delay(700);
  const display = await adb('shell', 'wm', 'size');
  const [, width, height] = [...display.matchAll(/(\d+)x(\d+)/g)].at(-1);
  const x = String(Number(width) / 2);
  await adb('shell', 'input', 'swipe', x, String(Number(height) * 0.83), x,
    String(Number(height) * 0.2), '500');
  await delay(700);
  const xml = await hierarchy(adb);
  const hasUnread = /content-desc="[^"]*Remote AI[^"]*5[^" ]* 条通知"/.test(xml);
  assert.equal(hasUnread, name.endsWith('unread-5'), 'Launcher accessibility must reflect the badge total.');
  await writeFile(path.join(output, `${name}.xml`), xml);
  await delay(1000);
  await screenshot(name);
  await adb('shell', 'am', 'start', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
  await delay(500);
}

await mkdir(output, { recursive: true });
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
await prepareHierarchy({ adb, output });
try {
  for (const scale of ['1.0', '1.3']) {
    await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
    await adb('shell', 'am', 'force-stop', app);
    await adb('shell', 'am', 'start', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
    await verify(5, `font-${scale}-unread`);
    await launcher(`android-light-font-${scale}-launcher-unread-5`);
    await tap('Read chats');
    await verify(3, `font-${scale}-chat-read`);
    await tap('Read all');
    await verify(0, `font-${scale}-all-read`);
    await launcher(`android-light-font-${scale}-launcher-read-0`);
    await tap('Unread');
    await verify(5, `font-${scale}-unread-again`);
    await tap('Sign out');
    await verify(0, `font-${scale}-signed-out`);
  }
  await writeFile(path.join(output, 'verification.json'), JSON.stringify({ serial, evidence }, null, 2));
} finally {
  await adb('shell', 'settings', 'put', 'system', 'font_scale', originalScale);
}
