import assert from 'node:assert/strict';

const origin = 'http://127.0.0.1:1497';

async function verifyPrivateLink({ adb, tap, find, screenshot, broadcast, scale, incoming,
  assertEventually, linkRequests, deliveryFrames }) {
  const direct = text => ({ ...incoming(text), recipient: { id: 'alice', account: 'alice@example.test' },
    receipts: true });
  const path = '/ChristopherVR/ooxml?a=1&a=2';
  await tap('返回聊天列表');
  broadcast(direct(origin + path));
  await tap('与 bob 私聊');
  await tap(origin + path);
  await assertEventually(() => linkRequests.includes(path), 'The private link should preserve repeated query keys');
  assert.equal((await find('访问地址')).text, origin + path);
  const message = direct('浏览时收到的消息');
  const received = status => deliveryFrames.some(frame => frame.id === message.id && frame.status === status);
  broadcast(message);
  await assertEventually(() => received('delivered'), 'The background chat should still receive messages');
  await find('访问地址');
  assert.ok(!received('read'), 'A hidden conversation must not mark the incoming message as read');
  await adb('shell', 'input', 'keyevent', '4');
  await find(message.text);
  await assertEventually(() => received('read'), 'Returning to the visible conversation should mark it as read');
  await screenshot(`android-${scale}-private`);
}

export async function verifyLoungeLinks(options) {
  const { adb, tap, find, screenshot, broadcast, scale, longPress, incoming,
    hideKeyboard, assertEventually, linkRequests } = options;
  const path = '/ChristopherVR/ooxml?utm_source=chatgpt.com';
  const docs = '/ChristopherVR/ooxml?view=docs';
  const back = () => adb('shell', 'input', 'keyevent', '4');
  linkRequests.length = 0;
  await tap('群聊');
  broadcast(incoming(origin + path));
  broadcast(incoming('[项目说明](' + origin + docs + '#readme)'));
  await find('项目说明');
  await tap('消息'); await adb('shell', 'input', 'text', 'draft'); await hideKeyboard();
  await screenshot(`android-${scale}-chat`);
  await longPress('项目说明'); await find('引用回复');
  await screenshot(`android-${scale}-menu`);
  await tap('引用回复'); await find('取消引用');
  await hideKeyboard(); await tap('取消引用');
  await find('draft');
  assert.equal(linkRequests.length, 0, 'Rendering and long-pressing must not visit the link');
  await tap(origin + path);
  await assertEventually(() => linkRequests.includes(path), 'The standalone tab should request the complete URL');
  assert.equal((await find('访问地址')).text, origin + path);
  await screenshot(`android-${scale}-browser`);
  await back(); await find('draft');
  await tap('添加内容'); await tap('历史记录');
  await tap('搜索消息或账户'); await adb('shell', 'input', 'text', 'docs');
  await adb('shell', 'input', 'keyevent', '66'); await find('返回聊天');
  const query = (await find('搜索消息或账户')).text;
  assert.equal(query.toLowerCase(), 'docs');
  await screenshot(`android-${scale}-search`);
  await tap('项目说明');
  await assertEventually(() => linkRequests.includes(docs), 'History links should open a browser tab');
  assert.equal((await find('访问地址')).text, origin + docs + '#readme');
  await back(); await find('项目说明');
  assert.equal((await find('搜索消息或账户')).text, query);
  await screenshot(`android-${scale}-history`);
  await tap('返回聊天'); await find('draft');
  await verifyPrivateLink(options);
  console.log(`PASS Android lounge links at font scale ${scale}`);
}
