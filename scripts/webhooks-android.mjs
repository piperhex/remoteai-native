import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocketServer } from 'ws';
import zh from '@remoteai/i18n/catalogs/client/zh';

const hookText = key => zh['client.webhooks.' + key];
const computer = { deviceId: randomUUID(), name: 'Office PC', connected: true, projects: true };
const createdAt = '2026-12-27T01:30:00Z';
const hook = { id: randomUUID(), deviceId: computer.deviceId, name: 'Dot', enabled: true, lastUsedAt: null,
  createdAt, defaultCwd: 'D:\\Projects\\reviews' };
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
      if (request.url !== '/device-switch') return stream.destroy();
      sockets.handleUpgrade(request, stream, head, client => {
        client.on('message', packet => {
          const event = JSON.parse(packet.toString());
          if (event.type !== 'subscribe-devices' || !event.capabilities?.includes('webhooks-account-v1')) return;
          assert.equal(event.accessToken, 'fixture-access');
          socket = client;
          socket.send(JSON.stringify({ type: 'devices-snapshot', devices: [] }));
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
      messages: messages.map(row => ({ ...row, message: row.message.slice(0, 24) })) };
    actions.push(input);
    const { action, id } = input;
    const current = messages.find(row => row.id === id);
    if (action === 'pending') return { pending: messages.filter(row => !row.handled).length };
    if (action === 'open') return current;
    if (action === 'resolve' || action === 'reopen') {
      current.handled = action === 'resolve';
      return { id };
    }
    if (action === 'projects') return { projects: [{ name: '代码评审', cwd: hook.defaultCwd }] };
    if (action === 'targetConversations') return { deviceId: input.deviceId, cwd: input.cwd,
      conversations: [{ threadId: 'local-1', name: '更新使用指南', cwd: hook.defaultCwd }] };
    if (action === 'forwardTo') {
      current.handled = true;
      current.threadId = input.threadId;
      return { status: 'sent', threadId: input.threadId, deviceId: input.deviceId };
    }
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
  return { reset, listen, deliver, respond, actions, close, setUnsupported(value) { unsupported = value; } };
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
  if (mode === 'light-1.0') await verifySending(fixture, { find, tap, shot, back });
  await verifyManagement(fixture, mode, ui, { find, tap, shot, back });
  await tap(/收件箱/);
  fixture.deliver(17, 'webhook-changed');
  await find(/PR #42/);
  await shot('overflow');
  for (let i = 0; i < 4; i++) await swipe();
  await find(/PR #58/);
  await shot('end');
  await back();
  await find('Webhook, 16');
  await shot('returned');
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
  await tap(zh['client.discovery.title']);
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

async function verifySending(fixture, { find, tap, shot, back }) {
  await tap(/PR #43/);
  await tap(hookText('append'));
  await tap(/更新使用指南/);
  await find(hookText('send'));
  await shot('forward');
  const sends = () => fixture.actions.filter(input => input.action === 'forwardTo');
  assert.equal(sends().length, 0);
  await tap(hookText('send'));
  await find(hookText('read'));
  assert.equal(sends().length, 1);
  assert.equal(sends()[0].threadId, 'local-1');
  assert.equal(sends()[0].deviceId, computer.deviceId);
  await shot('sent');
  await back();
}
