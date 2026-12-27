import assert from 'node:assert/strict';

async function doubleTapSend({ adb, find }) {
  const send = await find('发送');
  const [left, top, right, bottom] = [...send.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
  const x = String(Math.round((left + right) / 2));
  const y = String(Math.round((top + bottom) / 2));
  await adb('shell', 'input', 'tap', x, y);
  await adb('shell', 'input', 'tap', x, y);
}

export async function verifyLoungeComposer(options) {
  const { adb, tap, find, nodes, screenshot, scale, sent, broadcast, incoming, assertEventually,
    hideKeyboard } = options;
  const start = sent.length;
  const messages = () => sent.slice(start).map(message => message.text);
  const accept = () => broadcast({ type: 'accepted', id: sent.at(-1).id, sentAt: new Date().toISOString() });
  const type = value => adb('shell', 'input', 'text', value);
  await tap('消息'); await type('First');
  await doubleTapSend(options);
  await assertEventually(() => sent.length > start, 'The first message left the device');
  await type('Second');
  assert.equal((await find('消息')).text, 'Second');
  assert.deepEqual(messages(), ['First']);
  accept();
  await find('First');
  assert.equal((await find('消息')).text, 'Second');
  await screenshot(`composer-next-${scale}`);
  await tap('发送'); await type('Third');
  assert.deepEqual(messages(), ['First', 'Second']);
  broadcast({ type: 'rejected', id: sent.at(-1).id });
  await find('重试');
  assert.equal((await find('消息')).text, 'Third');
  await screenshot(`composer-retry-${scale}`);
  await tap('重试');
  assert.deepEqual(messages(), ['First', 'Second', 'Second']);
  accept(); await find('发送');
  assert.equal((await find('消息')).text, 'Third');
  await tap('发送');
  assert.deepEqual(messages(), ['First', 'Second', 'Second', 'Third']);
  accept(); await hideKeyboard(); await find('Third');
  const visible = await nodes();
  for (const text of ['First', 'Second', 'Third']) {
    assert.equal(visible.filter(node => node.text === text).length, 1, `Exactly one visible ${text}`);
  }
  await screenshot(`composer-sent-${scale}`);
  await tap('返回聊天列表');
  broadcast({ ...incoming('你好'), recipient: { id: 'alice', account: 'alice@example.test' }, receipts: true });
  await tap('与 bob 私聊'); await tap('消息'); await type('Private');
  await doubleTapSend(options);
  await find('对方已收到');
  assert.deepEqual(sent.slice(start + 4).map(message => [message.to, message.text]), [['bob', 'Private']]);
  await hideKeyboard(); await screenshot(`composer-private-${scale}`);
  await tap('返回聊天列表'); await tap('返回发现'); await find('在线交流');
  console.log(`PASS native consecutive sends, rejection, retry and navigation at font scale ${scale}`);
}
