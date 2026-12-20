// Use only with the isolated APK from android-device-fixture.init.gradle.
// ANDROID_SERIAL selects a USB device with adb reverse tcp:15437 tcp:15437.
// Launch the fixture first. The adb phase requires an existing manual wireless pairing.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { WebSocketServer } from 'ws';

const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Select an Android test device with ANDROID_SERIAL');
const phase = process.argv[2] || 'basic';
assert.ok(['basic', 'settings', 'adb', 'root'].includes(phase));
const app = 'com.codexswitch.mobile.wifidebugtest';
const output = path.resolve(process.env.DEVICE_OUTPUT ?? '.codex-tmp/android-device');
const exec = promisify(execFile);
const run = (...args) => exec('adb', ['-s', serial, ...args], {
  encoding: 'buffer', windowsHide: true, timeout: 30_000, maxBuffer: 12 * 1024 * 1024,
});
const adb = async (...args) => (await run(...args)).stdout.toString('utf8').trim();
const shell = (...args) => adb('shell', ...args);

async function foreground() {
  const focus = (await shell('dumpsys', 'window')).split('\n').find(line => line.includes('mCurrentFocus='));
  assert.ok(focus?.includes(app + '/'), 'Bring the isolated Android device fixture to the foreground');
}

async function nodes() {
  await foreground();
  const xml = await adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(value => [value[1], value[2]])))
    .filter(node => node.package === app);
}

async function control(label) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const visible = await nodes();
    const match = visible.find(node => node.text === label || node['content-desc'] === label);
    if (match) return match;
    await delay(250);
  }
  throw new Error('Missing fixture control ' + label);
}

async function tap(label) {
  const node = await control(label);
  assert.notEqual(node.enabled, 'false');
  const [left, top, right, bottom] = [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
  await foreground();
  await shell('input', 'tap', String((left + right) >> 1), String((top + bottom) >> 1));
  await delay(420);
}

async function capture(name) {
  await foreground();
  const { stdout } = await run('exec-out', 'screencap', '-p');
  await writeFile(path.join(output, name + '.png'), stdout);
}

function coordinator() {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 15437, path: '/device-switch' });
  let device;
  let installation;
  const pending = new Map();
  server.on('connection', socket => {
    socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      if (message.type === 'authenticate') {
        assert.equal(message.accessToken, 'local-fixture');
        assert.equal(message.platform, 'android');
        assert.deepEqual(message.capabilities, ['remote-command']);
        assert.match(message.deviceId, /^[0-9a-f-]{36}$/);
        installation ??= message.deviceId;
        assert.equal(installation, message.deviceId);
        device = socket;
        socket.send(JSON.stringify({ type: 'authenticated', deviceId: installation }));
      } else if (socket === device && message.type === 'remote-command-result') {
        pending.get(message.commandId)?.(message);
      }
    });
    socket.on('close', () => { if (socket === device) device = undefined; });
  });
  async function ready() {
    for (let i = 0; i < 100 && !device; i++) await delay(250);
    assert.ok(device, 'Fixture failed to register');
  }
  function request(command, options = {}) {
    assert.ok(device);
    const commandId = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Missing fixture response')), 36_000);
      pending.set(commandId, message => {
        clearTimeout(timer);
        pending.delete(commandId);
        resolve(message);
      });
      device.send(JSON.stringify({ type: 'remote-command', commandId,
        request: { command, cwd: null, shell: 'auto', timeoutSeconds: 10, ...options } }));
    });
  }
  return { ready, request, close: () => {
    for (const socket of server.clients) socket.terminate();
    server.close();
  } };
}

async function basic(request) {
  const denied = request('remoteai device-info');
  await control('允许在本机执行操作？');
  await capture('basic-approval');
  await tap('拒绝');
  assert.ok((await denied).error);
  const info = request('remoteai device-info');
  await control('允许在本机执行操作？');
  await tap('允许本次');
  const response = await info;
  assert.equal(response.data.exitCode, 0);
  assert.ok(JSON.parse(response.data.stdout).apiLevel > 0);
  assert.match((await request('id -u')).error, /Wi-Fi/);
  await control('Wi-Fi 调试');
  await capture('wireless-required');
  await shell('input', 'keyevent', 'BACK');
}

async function settings(host) {
  for (const [action, activity] of [
    ['open-settings', /com\.android\.settings\//],
    ['open-wifi', /(?:Wifi|Internet|NetworkProvider)/i],
    ['open-developer-options', /DevelopmentSettings/i],
  ]) {
    await foreground();
    const result = host.request('remoteai ' + action);
    await control('允许在本机执行操作？');
    await capture('basic-' + action);
    await tap('允许本次');
    const response = await result;
    assert.equal(response.data?.stdout, 'OK');
    let focus;
    for (let i = 0; i < 20; i++) {
      await delay(350);
      focus = (await shell('dumpsys', 'window')).split('\n').find(line => line.includes('mCurrentFocus='));
      if (focus && activity.test(focus)) break;
    }
    assert.match(focus, activity);
    await shell('am', 'start', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
    await host.ready();
  }
}

async function privileged(request) {
  const check = request("id -u; pwd; printf 'err' >&2; exit 7", { cwd: '/data/local/tmp' });
  await control('允许在本机执行命令？');
  await capture(phase + '-approval');
  await tap('允许本次');
  const result = await check;
  assert.equal(result.data?.stdout, (phase === 'root' ? '0' : '2000') + '\n/data/local/tmp\n');
  assert.equal(result.data.stderr, 'err');
  assert.equal(result.data.exitCode, 7);
  assert.equal(result.data.timedOut, false);
  const timeout = request('sleep 4', { timeoutSeconds: 1 });
  await control('允许在本机执行命令？');
  await tap('允许本次');
  assert.equal((await timeout).data.timedOut, true);
}

await mkdir(output, { recursive: true });
await foreground();
const host = coordinator();
try {
  await host.ready();
  const access = await host.request(': remoteai-android-access-v1');
  assert.equal(access.data.stdout, phase === 'settings' ? 'basic' : phase);
  if (phase === 'basic') await basic(host.request);
  else if (phase === 'settings') await settings(host);
  else await privileged(host.request);
  console.log('Verified Android ' + phase + ' consent and responses.');
} finally {
  host.close();
}
