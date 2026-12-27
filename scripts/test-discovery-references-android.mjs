// Use the -PreferencesTest APK and a fresh desktop e2e/mobile-fixture.mjs on a loopback port.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { checkAssistant } from './document-assistant-android.mjs';
import { replicaDriver } from './replica-android.mjs';
import { serveLibraries } from './library-android-server.mjs';
import { checkLoungeReference, checkShortMenu, loungeSocket } from './lounge-reference-android.mjs';

const { ANDROID_SERIAL: serial, LIBRARY_SCREENSHOTS: output, CHAT_TEST_API_PORT } = process.env;
const port = Number(CHAT_TEST_API_PORT);
assert.ok(serial && output && Number.isInteger(port) && port > 0 && port < 65536);
const peer = 'http://127.0.0.1:' + port;
const state = () => fetch(peer + '/test/state').then(response => response.json());
const initial = await state();
assert.equal(initial.connectedMobiles, 0);
const saveMap = process.argv.includes('--save-map');
const assistant = process.argv.includes('--assistant');
const lounge = process.argv.includes('--lounge') ? loungeSocket() : undefined;
const shortMenu = process.argv.includes('--short-menu');
if (saveMap || assistant || lounge) {
  assert.ok(initial.discoveryAgent, 'Run a fresh mobile fixture with CHAT_TEST_DISCOVERY=1');
}

// Keep Online Chat on the local fixture. Only the two device channels reach the test host.
function upgrade(request, socket, head) {
  if (lounge && request.url === '/lounge/socket') return lounge.upgrade(request, socket, head);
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
// Isolate each run's persistent chat history without clearing the test application's other data.
const email = lounge ? 'lounge-' + randomUUID() + '@example.test' : undefined;
const server = await serveLibraries({ upgrade, email, shortMenu, routes: {
  ...(lounge && { '/lounge/ticket': { ticket: 'lounge-test' } }),
  '/devices': await fetch(peer + '/devices').then(response => response.json()), '/sync/ssh-profiles': [ssh],
  '/fixture/route': response => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end('<meta name="viewport" content="width=device-width"><title>路线说明</title>'
      + '<main style="margin:32px;font:16px/1.7 sans-serif"><h2>路线说明</h2><p>明早十点在南门集合。</p></main>');
  },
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

async function contextGesture(name, mouse) {
  const [x, y] = center((await find(name)).bounds);
  if (mouse) {
    await foreground();
    const result = await adb('shell', 'uiautomator', 'runtest', '/system/framework/android.test.base.jar',
      '/data/local/tmp/chat-hierarchy.jar', '-e', 'fixture', 'references', '-e', 'x', String(x), '-e', 'y', String(y),
      '-c', 'dev.codexswitch.testing.NoteGestureTest');
    assert.match(result, /OK \(1 test\)/);
  } else await input('swipe', x, y, x, y, 800);
}

async function menu(name, mouse) {
  await contextGesture(name, mouse);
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
  const filename = extension ? `[${title(kind)}] ${name}${extension}` : name;
  const remove = label('nativeChat.removeAttachment').replace('{value1}', filename);
  await find(remove);
  assert.equal((await find(label('chat.chatMessage'))).text, 'Draft');
  await capture(prefix + '-' + kind + '-draft');
  if (!saveMap) await tap(remove);
}

async function waitForAgent(read) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const value = read((await state()).discoveryAgent);
    if (value) return value;
    await delay(250);
  }
  throw new Error('Timed out waiting for the test document response');
}

const digest = value => createHash('sha256').update(value).digest('hex');

async function documentRequest(source, command) {
  const requestId = randomUUID();
  const response = await fetch(peer + '/test/chat-event', { method: 'POST', body: JSON.stringify({
    method: 'discovery/document', params: { requestId, challenge: digest(requestId + ':' + source.binding) },
    command: { ...command, module: source.module, id: source.id, limit: 2 * 1024 * 1024 },
  }) });
  assert.ok(response.ok);
  return waitForAgent(agent => agent.requestId === requestId && agent.result);
}

async function verifyMapSave(prefix) {
  const map = files.find(([kind]) => kind === 'mindMap');
  await checkRow(map, prefix);
  await tap(label('shared.sendMessage'));
  const source = await waitForAgent(agent => agent.attachments?.[0]?.discovery);
  assert.equal(source.module, 'mind-map');
  const read = await documentRequest(source, { action: 'read' });
  assert.equal(read.status, 'read');
  const bytes = Buffer.from(read.data, 'base64');
  const book = JSON.parse(bytes.toString('utf8'));
  book.sheets[0].root.topic = '发布准备';
  const edit = { action: 'save', revision: digest(bytes), data: Buffer.from(JSON.stringify(book)).toString('base64') };
  assert.equal((await documentRequest(source, edit)).status, 'saved');
  assert.equal((await documentRequest(source, edit)).status, 'changed');
  const saved = await documentRequest(source, { action: 'read' });
  assert.equal(JSON.parse(Buffer.from(saved.data, 'base64').toString()).sheets[0].root.topic, '发布准备');
  await discoveryList();
  await tap(title('mindMap'), true);
  await tap(map[1]);
  await find('发布准备', true, 24);
  await capture(prefix + '-mindMap-saved');
}

try {
  await verify(async () => {
    const scaleNow = await adb('shell', 'settings', 'get', 'system', 'font_scale');
    const alternate = lounge && process.argv.includes('--alternate-themes');
    const layouts = alternate ? [['dark', '1.0'], ['light', '1.3']] : [['light', '1.0'], ['dark', '1.3']];
    if (scaleNow === '1.3') layouts.reverse();
    if (saveMap || process.argv.includes('--current-scale')) {
      assert.equal(layouts[0][1], scaleNow, 'Run at the current font scale of 1.0 or 1.3 only');
      layouts.pop();
      console.log('Verifying one layout only at font scale', scaleNow);
    }
    for (const [theme, scale] of layouts) {
      await start(theme, scale);
      if (shortMenu) {
        await checkShortMenu(driver, label, theme + '-' + scale);
        continue;
      }
      await find(label('chat.chatMessage'), false, 30);
      await find('连接体检', true, 24);
      if ((await find(label('chat.chatMessage'))).text !== 'Draft') {
        await tap(label('chat.chatMessage'));
        await input('text', 'Draft');
        await driver.dismissKeyboard();
      }
      if (lounge) {
        await checkLoungeReference({ driver, label, discoveryList, waitForAgent, documentRequest,
          contextGesture, lounge, state, theme, scale });
        continue;
      }
      if (assistant) {
        await checkAssistant({ driver, label, discoveryList, waitForAgent, documentRequest, peer, contextGesture,
          notesOnly: process.argv.includes('--notes-only'), prefix: theme + '-' + scale });
        continue;
      }
      if (saveMap) {
        await verifyMapSave(theme + '-' + scale);
        continue;
      }
      for (const file of files) await checkRow(file, theme + '-' + scale);
      const { operations } = await state();
      assert.equal(operations.some(row => ['send', 'steer', 'queueEnqueue'].includes(row.operation)), false);
    }
  }, emulator ? 'emulator' : 'device');
} finally { lounge?.close(); server.close(); }
