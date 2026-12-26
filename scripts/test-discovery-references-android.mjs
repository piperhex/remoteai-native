// Use the -PreferencesTest APK and a fresh desktop e2e/mobile-fixture.mjs on a loopback port.
import assert from 'node:assert/strict';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { replicaDriver } from './replica-android.mjs';
import { serveLibraries } from './library-android-server.mjs';

const { ANDROID_SERIAL: serial, LIBRARY_SCREENSHOTS: output, CHAT_TEST_API_PORT } = process.env;
const port = Number(CHAT_TEST_API_PORT);
assert.ok(serial && output && Number.isInteger(port) && port > 0 && port < 65536);
const peer = 'http://127.0.0.1:' + port;
const state = () => fetch(peer + '/test/state').then(response => response.json());
assert.equal((await state()).connectedMobiles, 0);

// Route only the two chat sockets to the test host. All file and account data remains in this fixture.
function upgrade(request, socket, head) {
  if (!['/device-chat', '/device-switch'].includes(request.url)) return socket.destroy();
  const upstream = createConnection(port, '127.0.0.1');
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
  socket.on('close', () => upstream.destroy());
  upstream.on('close', () => socket.destroy());
  upstream.write('GET ' + request.url + ' HTTP/1.1\r\n');
  for (const [key, value] of Object.entries(request.headers)) upstream.write(key + ': ' + value + '\r\n');
  upstream.write('\r\n');
  upstream.write(head);
  socket.pipe(upstream).pipe(socket);
}

const ssh = { id: 'dev', name: '开发服务器', host: 'dev.example.test', port: 22,
  username: 'developer', auth: 'key', revision: 1 };
const server = await serveLibraries({ upgrade, routes: {
  '/devices': await fetch(peer + '/devices').then(response => response.json()), '/sync/ssh-profiles': [ssh],
} });
const emulator = process.argv.includes('--emulator');
const driver = replicaDriver('references', {
  serial, output: emulator ? join(output, 'emulator') : output, port: server.port, title: ssh.name,
});
const { adb, capture, find, foreground, input, openDiscovery, screen, start, tap, verify } = driver;
const center = ([l, t, r, b]) => [(l + r) >> 1, (t + b) >> 1];
const label = key => zh['client.' + key];
const reference = label('discovery.referenceInAgentHub');
const title = kind => label(kind === 'ssh' ? 'discovery.ssh' : kind + '.title');
const files = [
  ['ssh', ssh.name, ''], ['notes', label('notes.untitled'), '.md'],
  ['workbooks', label('workbooks.untitled').replace('{number}', '1'), '.xlsx'],
  ['mindMap', label('mindMap.defaultFile'), '.json'], ['boards', label('boards.untitled'), '.excalidraw'],
];

async function menu(name, mouse) {
  const [x, y] = center((await find(name)).bounds);
  if (mouse) {
    await foreground();
    const result = await adb('shell', 'uiautomator', 'runtest', '/system/framework/android.test.base.jar',
      '/data/local/tmp/chat-hierarchy.jar', '-e', 'fixture', 'references', '-e', 'x', String(x), '-e', 'y', String(y),
      '-c', 'dev.codexswitch.testing.NoteGestureTest');
    assert.match(result, /OK \(1 test\)/);
  } else await input('swipe', x, y, x, y, 800);
  await find(reference);
  const rows = await screen();
  const popup = rows.find(row => row.type.endsWith('ScrollView') && row.label === name);
  assert.ok(popup);
  const [left, top, right, bottom] = popup.bounds;
  return rows.filter(({ label, bounds: [l, t, r, b] }) =>
    label && label !== name && l >= left && t >= top && r <= right && b <= bottom).map(item => item.label);
}

async function createFile(kind, name, prefix) {
  const grip = label('notes.moveItem').replace('{title}', name);
  if ((await screen()).some(item => item.label === grip)) return;
  await tap(label(kind + (kind === 'mindMap' ? '.newFrom' : '.create')));
  if (kind === 'mindMap') await tap(label('mindMap.createFile'));
  const back = label(kind + (kind === 'mindMap' ? '.backToFiles' : '.back'));
  await find(back, true, 28);
  if (kind === 'boards') {
    await find('矩形', true, 25);
    await capture(prefix + '-boards-canvas');
  }
  await delay(1700);
  await tap(back, true);
  await find(grip);
}

async function discoveryList() {
  await openDiscovery();
  for (let attempt = 0; attempt < 10; attempt++) {
    const list = (await screen()).find(item => item.type.endsWith('ScrollView')
      && item.label === label('discovery.title'));
    if (list) return list;
    await delay(300);
  }
  throw new Error('Discover list is not visible');
}

async function checkRow([kind, name, extension], prefix) {
  const list = await discoveryList();
  const [x, y] = center(list.bounds);
  const distance = Math.floor((list.bounds[3] - list.bounds[1]) / 3);
  const direction = kind === 'ssh' ? 1 : -1;
  await input('swipe', x, y + direction * distance, x, y - direction * distance, 360);
  await tap(title(kind), true);
  if (kind !== 'ssh') await createFile(kind, name, prefix);
  const choices = await menu(name, true);
  assert.equal(choices[0], reference);
  await capture(prefix + '-' + kind + '-mouse');
  await input('keyevent', '4');
  assert.deepEqual(await menu(name, false), choices);
  await capture(prefix + '-' + kind + '-touch');
  await tap(reference);
  const remove = label('nativeChat.removeAttachment').replace('{value1}', name + extension);
  await find(remove);
  assert.equal((await find(label('chat.chatMessage'))).text, 'Draft');
  await capture(prefix + '-' + kind + '-draft');
  await tap(remove);
}

try {
  await verify(async () => {
    const scaleNow = await adb('shell', 'settings', 'get', 'system', 'font_scale');
    const layouts = [['light', '1.0'], ['dark', '1.3']];
    if (scaleNow === '1.3') layouts.reverse();
    if (process.argv.includes('--current-scale')) {
      assert.equal(layouts[0][1], scaleNow, 'Run at the current font scale of 1.0 or 1.3 only');
      layouts.pop();
      console.log('Verifying one layout only at font scale', scaleNow);
    }
    for (const [theme, scale] of layouts) {
      await start(theme, scale);
      await find(label('chat.chatMessage'), false, 30);
      await find('连接体检', true, 24);
      await tap(label('chat.chatMessage'));
      await input('text', 'Draft');
      await driver.dismissKeyboard();
      for (const file of files) await checkRow(file, theme + '-' + scale);
      const { operations } = await state();
      assert.equal(operations.some(row => ['send', 'steer', 'queueEnqueue'].includes(row.operation)), false);
    }
  }, emulator ? 'emulator' : 'device');
} finally { server.close(); }
