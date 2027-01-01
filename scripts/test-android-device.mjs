// Use only with the isolated APK from android-device-fixture.init.gradle.
// ANDROID_SERIAL selects a USB device with adb reverse tcp:15437 tcp:15437.
// Launch the fixture first. The adb phase requires an existing manual wireless pairing.
// For adb-root, start at the Wi-Fi Root prompt on a paired test emulator with notifications enabled.
// For root-background, choose Allow all on the phone after the fixture connects to this script.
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
assert.ok(['basic', 'settings', 'adb', 'adb-root', 'root', 'root-background'].includes(phase));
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

async function control(label, interactive = false) {
  // The label inside a Root action is visible throughout its five-second countdown.
  const deadline = Date.now() + 8_000;
  do {
    const visible = await nodes();
    const match = visible.find(node => (node.text === label || node['content-desc'] === label)
      && (!interactive || (node.clickable === 'true' && node.enabled === 'true')));
    if (match) return match;
    await delay(250);
  } while (Date.now() < deadline);
  throw new Error('Missing fixture control ' + label);
}

async function tap(label) {
  const node = await control(label, true);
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
  async function reconnect() {
    assert.ok(device);
    const previous = device;
    device = undefined;
    previous.close(1001);
    await ready();
    assert.notEqual(device, previous);
  }
  return { ready, request, reconnect, close: () => {
    for (const socket of server.clients) socket.terminate();
    server.close();
  } };
}

async function waitForRootService(host) {
  // Approval can only be granted locally while online. Keep the test server running during setup.
  if (phase === 'root-background') {
    console.log('Enable Root, select Allow all and allow notifications on the test phone.');
  }
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const services = await shell('dumpsys', 'activity', 'services', app + '/com.codexswitch.device.RootCommandService');
    if (services.includes('isForeground=true')) {
      await host.ready();
      return;
    }
    await delay(750);
  }
  throw new Error('Root command notification did not start on the test device');
}

async function wirelessRoot(host) {
  const mode = async () => (await host.request(': remoteai-android-access-v1')).data?.stdout;
  const prompt = '允许以 Root 身份连接？';
  await control(prompt);
  await capture('adb-root-review');
  await tap('取消');
  assert.equal(await mode(), 'basic');
  await tap('连接');
  await control(prompt);
  await tap('确认连接');
  await control('逐条确认');
  await control('完成');
  assert.equal(await mode(), 'root');
  await capture('adb-root-connected');
  const first = host.request('id -u');
  await control('允许在本机执行命令？');
  await capture('adb-root-command');
  await tap('允许本次');
  assert.equal((await first).data?.stdout.trim(), '0');
  await tap('本次全部允许');
  await control('允许本次连接的所有命令？');
  await capture('adb-root-session-review');
  await tap('本次全部允许');
  assert.equal((await host.request('id -u')).data?.stdout.trim(), '0');
  await capture('adb-root-session');
  await tap('全部允许');
  await control('允许所有 Root 命令？');
  await capture('adb-root-allow-all-review');
  await tap('全部允许');
  await waitForRootService(host);
  await capture('adb-root-allow-all');
  await backgroundRoot(host);
  await tap('逐条确认');
  const next = host.request('id -u');
  await control('允许在本机执行命令？');
  await tap('拒绝');
  assert.ok((await next).error);
  await tap('断开连接');
  assert.equal(await mode(), 'basic');
  await tap('连接');
  await control(prompt);
  assert.equal(await mode(), 'basic');
  await shell('input', 'keyevent', 'BACK');
  await control('连接');
}

async function backgroundRoot(host) {
  const check = async () => {
    const focus = (await shell('dumpsys', 'window')).split('\n').find(line => line.includes('mCurrentFocus='));
    assert.ok(focus?.includes('Window{') && !focus.includes(app + '/'), 'Fixture must remain in the background');
    assert.equal((await host.request(': remoteai-android-access-v1')).data?.stdout, 'root');
    const result = await host.request('id -u');
    assert.equal(result.data?.exitCode, 0, result.error);
    assert.equal(result.data.stdout.trim(), '0');
    const info = await host.request('remoteai device-info');
    assert.ok(JSON.parse(info.data.stdout).apiLevel > 0);
  };
  await foreground();
  await shell('input', 'keyevent', 'HOME');
  try {
    await delay(1000);
    await check();
    await host.reconnect();
    await check();
  } finally {
    await shell('am', 'start', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
  }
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
if (phase === 'adb-root') {
  // Only automate the two local Root decisions on a disposable emulator.
  assert.equal(await shell('getprop', 'ro.kernel.qemu'), '1', 'Use a test emulator for adb-root');
}
const host = coordinator();
try {
  await host.ready();
  if (phase === 'root-background') await waitForRootService(host);
  const access = await host.request(': remoteai-android-access-v1');
  const mode = { settings: 'basic', 'adb-root': 'basic', 'root-background': 'root' }[phase] ?? phase;
  assert.equal(access.data.stdout, mode);
  if (phase === 'basic') await basic(host.request);
  else if (phase === 'adb-root') await wirelessRoot(host);
  else if (phase === 'settings') await settings(host);
  else if (phase === 'root-background') await backgroundRoot(host);
  else await privileged(host.request);
  console.log('Verified Android ' + phase + ' consent and responses.');
} finally {
  host.close();
}
