// Install the isolated APK built with request-error-fixture.init.gradle and -PconnectionAttemptsTest.
// Run the desktop mobile-fixture on port 15370 and reverse that port on the selected physical phone.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to the selected test device');
const app = 'com.codexswitch.mobile.connectionattempttest';
const output = path.resolve(process.env.ATTEMPTS_OUTPUT ?? '.codex-tmp/connection-attempts');
const entry = 'Relay 和 P2P 尝试日志';
const exec = promisify(execFile);
const run = (...args) => exec('adb', ['-s', serial, ...args], {
  encoding: 'buffer', windowsHide: true, timeout: 30_000, maxBuffer: 8 * 1024 * 1024,
});
const adb = async (...args) => (await run(...args)).stdout.toString('utf8').trim();
const shell = (...args) => adb('shell', ...args);

async function post(route, data) {
  const response = await fetch(`http://127.0.0.1:15370/test/${route}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  assert.equal(response.status, 200);
}

async function checkForeground() {
  const windows = await shell('dumpsys', 'window');
  const focus = windows.split('\n').find(line => line.includes('mCurrentFocus='));
  assert.ok(focus?.includes(app + '/'), 'The isolated fixture must be in front');
}

async function screen(label) {
  for (let attempt = 0; attempt < 8; attempt++) {
    await checkForeground();
    const xml = await adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
    const nodes = [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
      [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(value => [value[1], value[2]])));
    const visible = nodes.filter(node => node.package === app);
    if (visible.some(node => node.text === label || node['content-desc'] === label)) return visible;
    await delay(300);
  }
  assert.fail(`The expected control or message was missing: ${label}`);
}

function bounds(node) {
  assert.ok(node, 'Missing control');
  return [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
}

async function tap(nodes, label) {
  const node = nodes.find(item => item['content-desc'] === label || item.text === label);
  const [left, top, right, bottom] = bounds(node);
  await checkForeground();
  await shell('input', 'tap', String((left + right) >> 1), String((top + bottom) >> 1));
}

async function capture(name) {
  await checkForeground();
  const { stdout } = await run('exec-out', 'screencap', '-p');
  await writeFile(path.join(output, name + '.png'), stdout);
}

async function scrollToOldest(nodes) {
  const viewport = nodes.find(item => item.class === 'android.widget.ScrollView');
  const [left, top, right, bottom] = bounds(viewport);
  const x = String((left + right) >> 1);
  for (let step = 0; step < 8; step++) {
    if (nodes.some(item => item.text === '开始连接中转服务器')) return;
    await checkForeground();
    await shell('input', 'swipe', x, String(bottom - 80), x, String(top + 80), '300');
    nodes = await screen('连接尝试日志');
  }
  assert.fail('Could not scroll to the first relay attempt');
}

async function checkDirectHeading(nodes, prefix) {
  const viewport = nodes.find(item => item.class === 'android.widget.ScrollView');
  const [left, top, right, bottom] = bounds(viewport);
  const x = String((left + right) >> 1);
  await checkForeground();
  const overview = nodes;
  const title = bounds(overview.find(item => item.text === '当前 P2P 连接'));
  // The browser fixture offers WebRTC only, regardless of the selected UDP addresses.
  const badge = bounds(overview.find(item => item.text === '2/2'));
  assert.ok(badge[0] > title[2] && badge[2] <= right);
  assert.ok(badge[1] < title[3] && badge[3] > title[1]);
  assert.ok(badge[1] >= top && badge[3] <= bottom);
  assert.ok(overview.some(item => item.text === 'P2P 1'));
  assert.ok(overview.some(item => item.text === 'P2P 2'));
  await capture(prefix + '-direct');
  let paths = overview;
  const distance = title[1] - top - 80;
  if (distance > 140) {
    await shell('input', 'swipe', x, String(bottom - 100), x, String(bottom - 100 - distance), '750');
    paths = await screen('P2P 2');
  }
  assert.deepEqual(paths.filter(item => /^P2P [12]$/.test(item.text)).map(item => item.text), ['P2P 1', 'P2P 2']);
  assert.equal(paths.filter(item => item.text === 'WebRTC').length, 2);
  assert.equal(paths.filter(item => /^\d+ ms$/.test(item.text)).length, 2);
  const addresses = paths.filter(item => /:\d+ · UDP/.test(item.text));
  assert.equal(addresses.length, 4);
  assert.notEqual(addresses[0].text, addresses[2].text);
  await capture(prefix + '-paths');
}

async function scrollToEntry() {
  for (let step = 0; step < 5; step++) {
    const nodes = await screen('关闭连接体检');
    const [left, top, right, bottom] = bounds(nodes.find(item => item.class === 'android.widget.ScrollView'));
    const link = nodes.find(item => item['content-desc'] === entry);
    if (link && bounds(link)[1] >= top && bounds(link)[3] < bottom - 10) return nodes;
    const x = String((left + right) >> 1);
    await checkForeground();
    await shell('input', 'swipe', x, String(bottom - 100), x, String(top + 400), '650');
  }
  assert.fail('Unable to reach the attempt log');
}

async function checkLog(prefix) {
  await checkDirectHeading(await screen('当前 P2P 连接'), prefix);
  const overview = await scrollToEntry();
  await capture(prefix + '-health');
  await tap(overview, entry);
  const all = await screen('连接尝试日志');
  assert.ok(all.some(node => /:\d+ · UDP/.test(node.text)));
  await capture(prefix + '-all');
  await scrollToOldest(all);
  await capture(prefix + '-last');
  await tap(await screen('连接尝试日志'), 'Relay');
  const relay = await screen('ws://127.0.0.1:15370');
  assert.ok(relay.some(node => node.text === '开始连接中转服务器'));
  assert.ok(!relay.some(node => node.text.includes(' · UDP')));
  await capture(prefix + '-relay');
  await post('relay-issue', { reason: 'quota' });
  await screen('本月中转流量已用完');
  await capture(prefix + '-quota');
  await post('relay-issue', { reason: null });
  await tap(await screen('正在重新连接'), 'P2P');
  const direct = await screen('连接尝试日志');
  assert.ok(direct.some(node => /:\d+ · UDP/.test(node.text)));
  assert.ok(!direct.some(node => node.text.includes('ws://')));
  await capture(prefix + '-p2p');
  await tap(direct, '返回上一层');
  await tap(await scrollToEntry(), entry);
  await screen('返回上一层');
  await checkForeground();
  await shell('input', 'keyevent', 'BACK');
  const restored = await screen('当前 P2P 连接');
  await capture(prefix + '-back');
  await tap(restored, '关闭连接体检');
  await screen('P2P · 连接体检, 2/2');
}

async function checkScale(mode, scale) {
  await shell('am', 'force-stop', app);
  await post('reset', { transportVersion: 2 });
  await shell('settings', 'put', 'system', 'font_scale', scale);
  await shell('cmd', 'uimode', 'night', mode === 'dark' ? 'yes' : 'no');
  await shell('am', 'start', '-W', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
  const prefix = `android-${mode}-${scale}`;
  const chat = await screen('P2P · 连接体检, 2/2');
  await capture(prefix + '-header');
  await tap(chat, 'P2P · 连接体检, 2/2');
  try { await checkLog(prefix); }
  catch (error) {
    await capture(prefix + '-failure').catch(() => {});
    throw error;
  }
  console.log('PASS', prefix);
}

await mkdir(output, { recursive: true });
assert.ok((await shell('pm', 'path', app)).startsWith('package:'));
assert.ok((await adb('reverse', '--list')).includes('tcp:15370 tcp:15370'));
const scale = await shell('settings', 'get', 'system', 'font_scale');
const night = (await shell('cmd', 'uimode', 'night')).split(':').at(-1).trim();
assert.ok(['yes', 'no', 'auto'].includes(night) && Number(scale) > 0);
try {
  for (const mode of ['light', 'dark']) for (const size of ['1.0', '1.3']) await checkScale(mode, size);
} finally {
  await shell('am', 'force-stop', app);
  await shell('settings', 'put', 'system', 'font_scale', scale);
  await shell('cmd', 'uimode', 'night', night);
}
