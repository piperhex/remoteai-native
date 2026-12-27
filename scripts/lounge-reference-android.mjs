// Run test-discovery-references-android.mjs --lounge with the local discovery host and referencesTest APK.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocketServer } from 'ws';

const self = { id: 'discovery', account: '小周' };
const peer = { id: 'fixture-bob', account: '小林' };
const sample = ['发布说明已经整理好了。', '周五下午三点发布，可以吗？', '那我先把测试安排好。'];

export function loungeSocket() {
  const server = new WebSocketServer({ noServer: true });
  const sent = [];
  const started = Date.now();
  const ready = socket => {
    const push = frame => socket.send(JSON.stringify(frame));
    push({ type: 'ready', user: self, direct: true, receipts: true, blocked: [] });
    for (const direct of [true, false]) {
      sample.forEach((text, index) => push({ type: 'message', id: (direct ? 'direct-' : 'group-') + index,
        sender: peer, text, images: [], sentAt: new Date(started - (5 - index) * 60_000).toISOString(),
        ...(direct && { recipient: self, generation: 0, receipts: true }) }));
    }
  };
  function connected(socket) {
    const push = frame => socket.send(JSON.stringify(frame));
    socket.on('message', data => {
      const frame = JSON.parse(data);
      if (frame.type === 'authenticate') ready(socket);
      if (frame.type === 'ping') push({ type: 'pong' });
      if (frame.type === 'receipt') push({ type: 'receipt-confirm', id: frame.id,
        from: frame.to, to: self.id, status: frame.status });
      if (frame.type !== 'message') return;
      sent.push(frame);
      push({ ...frame, sender: self, sentAt: new Date().toISOString(), ...(frame.to && { recipient: peer }) });
      if (frame.to) push({ type: 'receipt', id: frame.id, from: frame.to, to: self.id, status: 'delivered' });
    });
  }
  return { sent,
    upgrade: (req, socket, head) => server.handleUpgrade(req, socket, head, connected),
    close() { for (const client of server.clients) client.terminate(); server.close(); },
  };
}

async function enterChat({ driver, label, discoveryList }, direct) {
  await discoveryList();
  await driver.tap(label('lounge.title'), true);
  const name = direct ? label('lounge.directWith').replace('{account}', peer.account) : label('lounge.groupChat');
  await driver.tap(name);
  return name;
}

async function openMessage(options, direct) {
  const { driver: { tap, find, capture }, label } = options;
  const name = await enterChat(options, direct);
  await find(sample[1], true);
  await capture(options.theme + '-' + options.scale + '-source');
  await tap(label('lounge.backToChats'));
  await tap(name);
  if (direct) {
    await tap(label('lounge.more'));
    await tap(label('lounge.history'));
    await find(label('lounge.backToChat'));
  }
  await find(sample[1], true);
}

async function selectMessage({ driver, label, contextGesture }, prefix) {
  const { capture, tap, find, input, screen } = driver;
  const reference = label('discovery.referenceInAgentHub');
  const gesture = async mouse => {
    const [, top, , bottom] = (await find(sample[1])).bounds;
    await contextGesture(sample[1], mouse);
    const action = await find(reference, true);
    assert.ok(action.bounds[1] >= bottom || action.bounds[3] <= top, 'Menu covers the referenced message');
    await capture(prefix + (mouse ? '-mouse' : '-touch'));
    return (await screen()).map(row => row.label || row.text).filter(Boolean);
  };
  const actions = await gesture(true);
  await input('keyevent', '4');
  assert.deepEqual(await gesture(false), actions);
  await tap(reference, true);
  const checkbox = label('lounge.agentSend');
  await find(checkbox);
  await capture(prefix + '-read');
  await input('keyevent', '4');
  await find(sample[1], true);
  await contextGesture(sample[1], false);
  await tap(reference, true);
  await tap(checkbox);
  await capture(prefix + '-write');
  await tap(label('lounge.agentAddReference'), true);
  await find('[' + label('lounge.title') + ']', true);
  assert.equal((await find(label('chat.chatMessage'))).text, 'Draft');
  await capture(prefix + '-draft');
}

async function exerciseAgent({ driver, label, documentRequest, waitForAgent, lounge, state }, direct) {
  const sent = lounge.sent.length;
  const previous = (await state()).discoveryAgent.attachments?.[0]?.discovery?.binding;
  await driver.tap(label('shared.sendMessage'));
  const source = await waitForAgent(agent => {
    const item = agent.attachments?.[0]?.discovery;
    return item?.binding !== previous && item;
  });
  assert.equal(source.module, 'lounge');
  assert.equal(source.allowSend, true);
  const read = await documentRequest(source, { action: 'read', before: 1, after: 1 });
  assert.equal(read.status, 'context');
  assert.deepEqual([...read.before, read.message, ...read.after].map(row => row.text), sample);
  const text = '周五下午三点可以，谢谢！';
  const send = await documentRequest(source, { action: 'send', text, replyToReference: direct });
  assert.equal(send.status, direct ? 'queued' : 'sent');
  for (let i = 0; i < 20 && lounge.sent.length === sent; i++) await delay(250);
  assert.equal(lounge.sent.length, sent + 1);
  assert.equal(lounge.sent.at(-1).text, text);
  assert.equal(lounge.sent.at(-1).to, direct ? peer.id : undefined);
  assert.equal(lounge.sent.at(-1).reply?.id, direct ? 'direct-1' : undefined);
  return text;
}

export async function checkShortMenu({ capture, find, input, screen, tap }, label, prefix) {
  const lastName = label('lounge.blockUser');
  const viewport = label('lounge.messageActions');
  await find(label('discovery.referenceInAgentHub'), true, 25);
  const menu = (await screen()).find(row => row.type.endsWith('ScrollView') && row.label === viewport);
  assert.ok(menu);
  const [left, top, right, bottom] = menu.bounds;
  const x = (left + right) >> 1;
  const last = () => find(lastName);
  const clipped = (await last()).bounds;
  await capture(prefix + '-scroll-start');
  await input('swipe', x, bottom - 16, x, top + 16, 400);
  const visible = (await last()).bounds;
  assert.ok(visible[1] < clipped[1] && visible[3] <= bottom && visible[1] >= top);
  await capture(prefix + '-scroll-end');
  await tap(lastName);
  assert.ok(!(await screen()).some(row => row.label === viewport));
}

export async function checkLoungeReference(options) {
  const { state, theme, scale } = options;
  const direct = theme === 'dark';
  const initial = (await state()).discoveryAgent.attachments;
  await openMessage(options, direct);
  await selectMessage(options, theme + '-' + scale);
  assert.deepEqual((await state()).discoveryAgent.attachments, initial);
  const sent = await exerciseAgent(options, direct);
  await enterChat(options, direct);
  await options.driver.find(sent, true);
  await options.driver.capture(theme + '-' + scale + '-sent');
  console.log('Verified Online Chat reference and scoped send', theme, scale);
}
