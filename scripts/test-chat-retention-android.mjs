import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const exec = promisify(execFile);
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to the test device or emulator');
const app = 'com.codexswitch.mobile.chatretentiontest';
const output = fileURLToPath(new URL('../.codex-tmp/chat-retention/', import.meta.url));
const adb = async (...args) => (await exec('adb', ['-s', serial, ...args], {
  windowsHide: true, timeout: 60_000, maxBuffer: 8 * 1024 * 1024,
})).stdout.trim();

async function nodes() {
  await adb('shell', 'uiautomator', 'dump', '/sdcard/chat-retention.xml');
  const xml = await adb('shell', 'cat', '/sdcard/chat-retention.xml');
  await writeFile(path.join(output, 'latest-ui.xml'), xml);
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attribute => [attribute[1], attribute[2]])));
}

async function find(label) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const current = await nodes();
    const node = current.find(node => node.text === label || node['content-desc'] === label);
    if (node) return node;
    await delay(250);
  }
  throw new Error(`Missing fixture control: ${label}`);
}

async function tap(label) {
  const node = await find(label);
  const [left, top, right, bottom] = node.bounds.match(/\d+/g).map(Number);
  await adb('shell', 'input', 'tap', String((left + right) / 2), String((top + bottom) / 2));
}

async function screenshot(name) {
  const result = await exec('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], {
    windowsHide: true, encoding: 'buffer', maxBuffer: 16 * 1024 * 1024,
  });
  await writeFile(path.join(output, `${name}.png`), result.stdout);
}

function messagePositions(current) {
  assert.ok(!current.some(node => node.text.includes('正在加载聊天记录')), 'The chat must remain visible');
  return current.filter(node => /历史消息 \d+/.test(node.text)).map(node => [node.text, node.bounds]);
}

async function resumeChat(label, before) {
  const pid = await adb('shell', 'pidof', app);
  await adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
  await delay(900);
  await adb('shell', 'am', 'start', '-W', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
  await delay(500);
  // The fixture delays subsequent history reads by five seconds.
  await screenshot(`${label}-resumed`);
  assert.equal(await adb('shell', 'pidof', app), pid);
  assert.deepEqual(messagePositions(await nodes()), before, 'Backgrounding must preserve messages and position');
}

await mkdir(output, { recursive: true });
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
try {
  for (const scale of ['1.0', '1.3']) {
    await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
    await adb('shell', 'am', 'force-stop', app);
    await adb('shell', 'am', 'start', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
    await find('聊天记录保留验证');
    await delay(1500);
    for (const mode of ['light', 'dark']) {
      if (mode === 'dark') await tap('主题');
      const before = messagePositions(await nodes());
      assert.ok(before.length, 'The loaded chat must expose resident messages');
      await screenshot(`android-${mode}-font-${scale}-chat-before`);
      await resumeChat(`android-${mode}-font-${scale}-chat`, before);
      await tap('浏览器');
      await find('管理标签页（1）');
      await screenshot(`android-${mode}-font-${scale}-browser`);
      await tap('聊天');
      await find('聊天记录保留验证');
      await screenshot(`android-${mode}-font-${scale}-chat-returned`);
      assert.deepEqual(messagePositions(await nodes()), before, 'Browser navigation must preserve messages and position');
    }
  }
  console.log('Chat survives backgrounding and browser navigation at font scales 1.0/1.3 in both themes.');
} finally {
  await adb('shell', 'settings', 'put', 'system', 'font_scale', originalScale);
}
