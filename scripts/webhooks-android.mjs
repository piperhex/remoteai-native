import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createConnection } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocketServer } from 'ws';
import zh from '@remoteai/i18n/catalogs/client/zh';

const hookText = key => zh['client.webhooks.' + key];
const computer = { deviceId: randomUUID(), name: 'Office PC', connected: true, projects: true };
// Optional desktop e2e/mobile-fixture.mjs with CHAT_TEST_DISCOVERY=1 for the real chat composer.
const chatPort = Number(process.env.CHAT_TEST_API_PORT);
const peer = chatPort ? 'http://127.0.0.1:' + chatPort : undefined;
const conversation = { threadId: 'demo-chat', name: '移动端聊天体验', cwd: 'F:/projects/demo' };
const devices = peer ? [{ deviceId: computer.deviceId, name: computer.name, platform: 'Windows', online: true,
  capabilities: ['webhooks-account-v1'], localProxyRunning: false, lastSeenAt: new Date().toISOString() }] : [];
const createdAt = '2026-12-27T01:30:00Z';
const hook = { id: randomUUID(), deviceId: computer.deviceId, name: 'Dot', enabled: true, lastUsedAt: null,
  createdAt, defaultCwd: conversation.cwd };
const publicBaseUrl = 'https://map.test';
const sample = '评审完成，发现两处需要确认的问题。\n\n1. 保存前需要检查名称是否为空。\n2. 网络超时后，重新提交可能产生重复记录。';

function deliveries(length) {
  return Array.from({ length }, (_, index) => ({
    id: randomUUID(), deviceId: computer.deviceId, hookId: hook.id, title: '代码评审 · PR #' + (42 + index),
    message: sample, source: hook.name, createdAt, handled: index === 2,
  }));
}

export function createWebhookFixture(port) {
  let messages, socket, hooks;
  let unsupported = false;
  const actions = [];
  const sockets = new WebSocketServer({ noServer: true });
  function reset() {
    actions.length = 0;
    messages = [];
    hooks = [hook];
    socket = undefined;
    unsupported = false;
  }
  function listen(server) {
    server.on('upgrade', (request, stream, head) => {
      if (peer && request.url === '/device-chat') {
        const upstream = createConnection(chatPort, '127.0.0.1');
        upstream.on('error', () => stream.destroy());
        stream.on('error', () => upstream.destroy());
        stream.on('close', () => upstream.destroy());
        upstream.on('close', () => stream.destroy());
        upstream.write('GET /device-chat HTTP/1.1\r\n');
        for (const [key, value] of Object.entries(request.headers)) upstream.write(key + ': ' + value + '\r\n');
        upstream.write('\r\n');
        upstream.write(head);
        stream.pipe(upstream).pipe(stream);
        return;
      }
      if (request.url !== '/device-switch') return stream.destroy();
      sockets.handleUpgrade(request, stream, head, client => {
        client.on('message', packet => {
          const event = JSON.parse(packet.toString());
          if (event.type !== 'subscribe-devices') return;
          assert.equal(event.accessToken, 'fixture-access');
          if (event.capabilities?.includes('webhooks-account-v1')) socket = client;
          client.send(JSON.stringify({ type: 'devices-snapshot', devices }));
        });
      });
    });
  }
  function deliver(length, type, link = false) {
    assert.ok(socket, 'The device subscription must advertise Webhook support');
    messages = deliveries(length);
    if (link) messages[0].message += '\n\n[查看评审报告](http://127.0.0.1:' + port + '/webhook-review)';
    socket.send(JSON.stringify({ type }));
  }
  function reply(input) {
    if (!input) return { computers: [computer], hooks: hooks.filter(row => row.deviceId),
      unboundHooks: hooks.filter(row => !row.deviceId), requestTargets: true, forwardTargets: true, publicBaseUrl,
      inboxStatuses: true, index: messages.map(({ id, handled }) => ({ id, handled })) };
    actions.push(input);
    const { action, id } = input;
    const current = messages.find(row => row.id === id);
    if (action === 'pending') return { pending: messages.filter(row => !row.handled).length };
    if (action === 'inboxStatuses') {
      return { statuses: input.ids.map(id => ({ id, handled: messages.find(row => row.id === id)?.handled ?? null })) };
    }
    if (action === 'inboxHeaders') {
      assert.ok(input.ids.length <= 50);
      const headers = messages.filter(row => input.ids.includes(row.id))
        .map(({ id, deviceId, hookId, source, title, createdAt }) =>
          ({ id, deviceId, hookId, source, title, createdAt }));
      return { headers };
    }
    if (action === 'open') return current;
    if (action === 'resolve' || action === 'reopen') {
      current.handled = action === 'resolve';
      return { id };
    }
    if (action === 'projects') return { projects: [{ name: '演示项目', cwd: hook.defaultCwd }] };
    if (action === 'targetConversations') return { deviceId: input.deviceId, cwd: input.cwd,
      conversations: [conversation] };
    if (action === 'createUnbound' || action === 'rotate') {
      const issued = id ?? randomUUID();
      if (!id) hooks.push({ ...hook, name: input.name, id: issued, deviceId: null, defaultCwd: undefined });
      return { id: issued, publicBaseUrl, key: 'whk_' + 'example'.padEnd(43, '0') };
    }
    if (action === 'delete') {
      hooks = hooks.filter(row => row.id !== id);
      return { id };
    }
    throw new Error('Unexpected operation ' + action);
  }
  function respond(request, response) {
    if (request.url === '/webhook-review') {
      assert.equal(request.headers.authorization, undefined);
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end('<meta name="viewport" content="width=device-width"><h1>评审报告正文</h1>');
      return;
    }
    assert.equal(request.headers.authorization, 'Bearer fixture-access');
    if (request.method === 'GET') {
      const query = new URL(request.url, 'http://127.0.0.1').searchParams;
      assert.equal(query.get('inbox'), 'index');
    }
    if (unsupported) {
      response.writeHead(404, { 'Content-Type': 'application/json' });
      response.end('{}');
      return;
    }
    let body = '';
    request.setEncoding('utf8');
    request.on('data', segment => { body += segment; });
    request.on('end', () => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(reply(body && JSON.parse(body))));
    });
  }
  function close() {
    sockets.clients.forEach(client => client.terminate());
    sockets.close();
  }
  return { reset, listen, deliver, respond, actions, close, devices, setUnsupported(value) { unsupported = value; } };
}

function controls({ nodes, foreground, tapNode, screenshot, adb }, mode) {
  async function find(label) {
    for (let attempt = 0; attempt < 10; attempt++) {
      await foreground();
      const row = (await nodes()).findLast(item => item.rect[3] > item.rect[1] &&
        [item.text, item['content-desc']].some(text => label instanceof RegExp ? label.test(text) : text === label));
      if (row) return row;
      await delay(250);
    }
    throw new Error('Missing control ' + label);
  }
  const tap = async label => tapNode(await find(label), 520);
  const shot = async name => { await foreground(); await screenshot(mode + '-' + name); };
  async function swipe() {
    const [, width, height] = [...(await adb('shell', 'wm', 'size')).matchAll(/(\d+)x(\d+)/g)].at(-1);
    const x = String(Math.floor(width * 0.5));
    await foreground();
    await adb('shell', 'input', 'swipe', x, String(Math.floor(height * .78)),
      x, String(Math.floor(height * .34)), '200');
    await delay(650);
  }
  return { find, tap, shot, swipe };
}

async function enterInbox(fixture, mode, ui, { find, tap, shot, back }) {
  await tap(zh['client.discovery.title']);
  await find(zh['client.mail.title']);
  if (mode === 'dark-1.0') {
    fixture.setUnsupported(true);
    await ui.openEntry('Webhook');
    await find(hookText('unsupported'));
    await shot('unsupported');
    fixture.setUnsupported(false);
    await tap(hookText('refresh'));
    await find(hookText('empty'));
    await back();
    await find(zh['client.mail.title']);
  }
  fixture.deliver(3, 'webhook-message', mode === 'dark-1.0');
  await find(hookText('openInbox'));
  await shot('notice');
  await find('Webhook, 2');
  if (mode === 'dark-1.0') await tap(hookText('openInbox'));
  else {
    await delay(5100);
    await shot('discovery');
    await ui.openEntry('Webhook, 2');
  }
  await find(/PR #42/);
  await shot('inbox');
  assert.ok(!fixture.actions.some(input => input.action === 'open'));
}

export async function verifyWebhooks(fixture, mode, ui) {
  const { find, tap, shot, swipe } = controls(ui, mode);
  const back = () => ui.systemBack('key');
  await enterInbox(fixture, mode, ui, { find, tap, shot, back });
  await tap(hookText('batch'));
  await tap(/PR #42/);
  await find(hookText('selectedCount').replace('{count}', '1'));
  await shot('batch-fit');
  await tap(hookText('selectPending'));
  await find(hookText('selectedCount').replace('{count}', '2'));
  await back();
  await find(hookText('batch'));
  await tap(/PR #42/);
  await find(hookText('resolve'));
  await shot('message');
  if (mode === 'dark-1.0') {
    await tap(/查看评审报告/);
    await find('评审报告正文');
    await shot('browser');
    await back();
    await find(hookText('resolve'));
  }
  await tap(zh['client.app.accounts']);
  await tap(zh['client.discovery.title'] + ', 2');
  await tap(hookText('resolve'));
  await find(hookText('reopen'));
  await back();
  await find(/PR #43/);
  await tap(/PR #42/);
  await find(hookText('reopen'));
  await tap(hookText('refresh'));
  await find(hookText('reopen'));
  await back();
  await find(/PR #43/);
  assert.equal(fixture.actions.filter(action => action.action === 'open').length, 1);
  assert.equal(fixture.actions.filter(action => action.action === 'inboxHeaders').length, 1);
  await verifyManagement(fixture, mode, ui, { find, tap, shot, back });
  await tap(/收件箱/);
  fixture.deliver(53, 'webhook-changed');
  await tap(zh['client.mobile.nextPage']);
  await find(/PR #94/);
  await shot('page-two');
  await tap(zh['client.mobile.previousPage']);
  await find(/PR #42/);
  assert.deepEqual(fixture.actions.filter(item => item.action === 'inboxHeaders').map(item => item.ids.length),
    [3, 50, 3]);
  assert.equal(fixture.actions.filter(item => item.action === 'open').length, 1);
  fixture.deliver(17, 'webhook-changed');
  await find(zh['client.discovery.title'] + ', 16');
  await find(/PR #42/);
  await shot('overflow');
  await tap(hookText('batch'));
  await tap(hookText('selectPending'));
  await find(hookText('selectedCount').replace('{count}', '16'));
  await shot('batch-pending');
  for (let i = 0; i < 4; i++) await swipe();
  await find(/PR #58/);
  await shot('batch-end');
  await tap(hookText('append'));
  await tap(new RegExp(conversation.name));
  await find(hookText('addToDraft'));
  await shot('batch-append');
  await back();
  await tap(hookText('createChat'));
  await find(hookText('addToDraft'));
  await shot('batch-new');
  await back();
  await back();
  await find(hookText('batch'));
  await back();
  await find('Webhook, 16');
  await shot('returned');
  assert.deepEqual(fixture.actions.filter(a => ['resolve', 'reopen', 'forward', 'forwardTo'].includes(a.action))
    .map(a => a.action), ['resolve']);
  if (peer) await verifyDraft(fixture, mode, ui, { find, tap, shot, back });
  console.log('PASS ' + mode + ' Webhook entry, pending count, detail, management, scrolling and Back');
}

async function verifyManagement(fixture, mode, ui, { find, tap, shot, back }) {
  await tap(hookText('manage'));
  await tap(/Dot/);
  await find(hookText('editTarget'));
  await shot('settings');
  await tap(hookText('editTarget'));
  await find(hookText('cancel'));
  await shot('edit');
  await back();
  await tap(hookText('back'));
  await tap(hookText('create'));
  await find(hookText('cancel'));
  await shot('create');
  if (mode === 'light-1.0') await verifyCreation(fixture, ui, { tap, find, shot, back });
  else await tap(hookText('cancel'));
}

async function verifyCreation(fixture, ui, { tap, find, shot, back }) {
  const input = (await ui.nodes()).find(item => item.class === 'android.widget.EditText');
  assert.ok(input, 'The first field must allow entering the Webhook name');
  await ui.tapNode(input, 550);
  await ui.foreground();
  // Digits commit directly on both Pinyin and Latin keyboards, without changing the system input method.
  const name = '20261229';
  await ui.adb('shell', 'input', 'text', name);
  await find(name);
  await shot('typing');
  if ((await ui.adb('shell', 'dumpsys', 'input_method')).includes('mInputShown=true')) await back();
  await tap(zh['client.app.accounts']);
  await tap(zh['client.discovery.title'] + ', 1');
  await find(name);
  await shot('draft');
  await tap(hookText('create'));
  await find(hookText('created'));
  await back();
  await tap(hookText('saved'));
  await tap(hookText('rotate'));
  await tap(hookText('cancel'));
  assert.ok(!fixture.actions.some(input => input.action === 'rotate'));
  await tap(hookText('rotate'));
  await tap(hookText('rotate'));
  await find(hookText('rotated'));
  await tap(hookText('saved'));
  await tap(hookText('delete'));
  await tap(hookText('delete'));
  await find(/Dot/);
  const changes = fixture.actions.map(input => input.action)
    .filter(action => ['createUnbound', 'rotate', 'delete'].includes(action));
  assert.deepEqual(changes, ['createUnbound', 'rotate', 'delete']);
}

const state = () => fetch(peer + '/test/state').then(response => response.json());
const sends = snapshot => snapshot.operations.filter(({ operation }) =>
  ['start', 'send', 'steer', 'queueEnqueue', 'sendBatch'].includes(operation));

async function waitForAgent(read) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const result = read((await state()).discoveryAgent);
    if (result) return result;
    await delay(250);
  }
  throw new Error('Timed out waiting for the Webhook reference response');
}

async function statusCommand(source, command) {
  const requestId = randomUUID();
  const challenge = createHash('sha256').update(requestId + ':' + source.binding).digest('hex');
  const response = await fetch(peer + '/test/chat-event', { method: 'POST', body: JSON.stringify({
    method: 'discovery/document', params: { requestId, challenge },
    command: { module: source.module, id: source.id, ...command },
  }) });
  assert.ok(response.ok);
  return waitForAgent(agent => agent.requestId === requestId && agent.result);
}

async function verifyStatus(fixture, previous) {
  const files = await waitForAgent(agent => agent.attachments?.[0]?.discovery?.binding !== previous
    && agent.attachments);
  assert.equal(files.length, 1);
  const { discovery, data } = files[0];
  assert.equal(discovery.module, 'webhooks');
  const { messages } = JSON.parse(Buffer.from(data, 'base64').toString('utf8'));
  assert.equal(messages.length, 16);
  assert.ok(messages.every(row => row.message === sample && !row.handled));
  const changed = () => fixture.actions.filter(a => ['resolve', 'reopen', 'forward', 'forwardTo'].includes(a.action));
  assert.equal(changed().length, 1, 'Sending a reference does not handle any messages');
  const id = messages[0].id;
  const initial = fixture.actions.length;
  const run = command => statusCommand(discovery, command);
  const messageIds = [id, randomUUID()];
  assert.deepEqual(await run({ action: 'setStatus', messageIds, handled: true }), { status: 'invalid' });
  assert.deepEqual(await run({ action: 'getStatus', messageIds }), { status: 'invalid' });
  assert.equal(fixture.actions.length, initial);
  assert.deepEqual(await run({ action: 'getStatus' }), {
    status: 'statuses', messages: messages.map(({ id, handled }) => ({ id, handled })),
  });
  assert.equal(changed().length, 1);
  for (const handled of [true, false]) {
    assert.deepEqual(await run({ action: 'setStatus', messageIds: [id], handled }),
      { status: 'updated', messageIds: [id] });
    assert.deepEqual(await run({ action: 'getStatus', messageIds: [id] }),
      { status: 'statuses', messages: [{ id, handled }] });
  }
  const reads = fixture.actions.slice(initial).filter(a => !['resolve', 'reopen', 'pending'].includes(a.action));
  assert.deepEqual(reads, [messages.map(row => row.id), [id], [id]].map(ids => ({ action: 'inboxStatuses', ids })));
  assert.deepEqual(changed().slice(1), [{ action: 'resolve', id }, { action: 'reopen', id }]);
}

async function verifyDraft(fixture, mode, ui, { find, tap, shot, back }) {
  const initial = await state();
  assert.ok(initial.discoveryAgent, 'Start mobile-fixture.mjs with CHAT_TEST_DISCOVERY=1');
  const append = mode.startsWith('dark');
  await ui.openEntry('Webhook, 16');
  await tap(hookText('batch'));
  await tap(hookText('selectPending'));
  await find(hookText('selectedCount').replace('{count}', '16'));
  await tap(hookText(append ? 'append' : 'createChat'));
  if (append) await tap(new RegExp(conversation.name));
  await tap(hookText('addToDraft'));
  const filename = '[Webhook] ' + hookText('referenceName').replace('{count}', '16') + '.json';
  const remove = zh['client.nativeChat.removeAttachment'].replace('{value1}', filename);
  await find(remove);
  const input = zh['client.chat.chatMessage'];
  await tap(input);
  const text = '20261230';
  await ui.foreground();
  await ui.adb('shell', 'input', 'text', text);
  assert.ok((await find(input)).text.includes(text));
  if ((await ui.adb('shell', 'dumpsys', 'input_method')).includes('mInputShown=true')) await back();
  await shot(append ? 'batch-append-draft' : 'batch-new-draft');
  assert.deepEqual(sends(await state()), sends(initial));
  assert.equal(fixture.actions.filter(a => ['resolve', 'reopen', 'forward', 'forwardTo'].includes(a.action)).length, 1);
  if (mode === 'light-1.0') {
    await tap(zh['client.shared.sendMessage']);
    await verifyStatus(fixture, initial.discoveryAgent.attachments?.[0]?.discovery?.binding);
  } else {
    if (mode === 'dark-1.0') await appendSingle({ tap, find, shot, openEntry: ui.openEntry }, remove, text);
    await tap(remove);
    assert.ok((await find(input)).text.includes(text));
    assert.ok(!(await ui.nodes()).some(node => node['content-desc'] === remove));
    assert.deepEqual(sends(await state()), sends(initial));
  }
}

async function appendSingle({ tap, find, shot, openEntry }, remove, text) {
  await tap(zh['client.discovery.title'] + ', 16');
  await openEntry('Webhook, 16');
  await tap(/PR #44/);
  await tap(hookText('append'));
  await tap(new RegExp(conversation.name));
  await tap(hookText('addToDraft'));
  const single = zh['client.nativeChat.removeAttachment'].replace('{value1}', '[Webhook] 代码评审 · PR #44.json');
  await find(single);
  await find(remove);
  assert.ok((await find(zh['client.chat.chatMessage'])).text.includes(text));
  await shot('batch-keeps-attachments');
  await tap(single);
  await find(remove);
}
