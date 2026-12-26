import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to the selected test device');
const socketTest = process.env.REQUEST_ERROR_SCENARIO === 'websocket';
const app = socketTest ? 'com.codexswitch.mobile.proxywebsockettest' : 'com.codexswitch.mobile.requesterrortest';
const COMMAND_TIMEOUT_MS = 30_000;
const INSTALL_TIMEOUT_MS = 180_000;
const api = process.env.CHAT_TEST_FIXTURE_URL ?? 'http://127.0.0.1:15370';
const output = path.resolve(process.env.REQUEST_ERROR_OUTPUT ?? path.join(root, '.codex-tmp/request-errors'));
const failure = { method: 'error', params: { threadId: 'demo-chat', turnId: 'scoped-error', willRetry: false,
  error: { message: 'unexpected status 502 Bad Gateway, url: http://127.0.0.1:51524/responses' } } };
const adb = async (...args) => (await exec('adb', ['-s', serial, ...args], {
  encoding: 'utf8', timeout: args[0] === 'install' ? INSTALL_TIMEOUT_MS : COMMAND_TIMEOUT_MS,
  windowsHide: true, maxBuffer: 4 * 1024 * 1024,
})).stdout.trim();
async function post(route, data = {}) {
  const response = await fetch(`${api}/test/${route}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  assert.equal(response.status, 200);
}
async function waitFor(label) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const xml = await hierarchy(adb);
    await writeFile(path.join(output, 'latest-ui.xml'), xml);
    if (typeof label === 'string' ? xml.includes(label) : label.test(xml)) return xml;
    await delay(500);
  }
  assert.fail(`Missing native control: ${label}`);
}
async function tap(label, snapshot) {
  const xml = snapshot ?? await waitFor(label);
  const nodes = [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(value => [value[1], value[2]])));
  const node = nodes.find(value => value.package === app && (value.text === label || value['content-desc'] === label));
  assert.ok(node, `Missing exact native control: ${label}`);
  const [left, top, right, bottom] = [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
  await adb('shell', 'input', 'tap', String((left + right) >> 1), String((top + bottom) >> 1));
}
async function openFixtureChat() {
  const title = '移动端聊天体验';
  const question = '帮我整理今天的工作计划';
  await waitFor(/P2P|Relay/);
  // A font or theme change can recreate the activity while it restores the drawer.
  // Only reopen it if the fixture is still showing the empty new chat.
  for (let attempt = 0; attempt < 3; attempt++) {
    const xml = await waitFor(/打开聊天列表|移动端聊天体验/);
    if (xml.includes(question)) return;
    if (xml.includes(title)) break;
    if (attempt && !xml.includes('想一起完成什么')) break;
    await tap('打开聊天列表', xml);
    await delay(800);
  }
  await tap(title);
  await waitFor(question);
}
async function screenshot(name) {
  const { stdout } = await exec('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], {
    encoding: 'buffer', timeout: COMMAND_TIMEOUT_MS, windowsHide: true, maxBuffer: 16 * 1024 * 1024,
  });
  await writeFile(path.join(output, `${name}.png`), stdout);
}
function bounds(xml, label) {
  const node = [...xml.matchAll(/<node\b([^>]*)>/g)].find(match => match[1].includes(`text="${label}"`)
    || match[1].includes(`content-desc="${label}"`));
  assert.ok(node, `Missing bounds: ${label}`);
  return [...node[1].match(/bounds="([^"]+)"/)[1].matchAll(/\d+/g)].map(value => Number(value[0]));
}
async function emit(method, params) {
  await post('chat-event', { method, params: { threadId: 'demo-chat', turnId: 'scoped-error', ...params } });
}
async function checkTimeline(label) {
  const retryText = '连接暂时中断，Codex 正在重试…';
  await emit('error', { ...failure.params, willRetry: true, error: { ...failure.params.error,
    eventId: 'first-retry', occurredAtMs: Date.now(), retryAtMs: Date.now() + 90_000 } });
  await emit('item/started', { item: { id: 'empty', type: 'reasoning', summary: [] } });
  const retrying = await waitFor(retryText);
  assert.ok(bounds(retrying, retryText)[1] < bounds(retrying, '查看任务计划')[1]);
  assert.equal([...retrying.matchAll(new RegExp(`text="${retryText}"`, 'g'))].length, 1);
  assert.ok(!retrying.includes('unexpected status 502'));
  await emit('error', { willRetry: true, error: { ...failure.params.error,
    eventId: 'second-retry', occurredAtMs: Date.now(), retryAtMs: Date.now() + 90_000 } });
  await waitFor('×2');
  const collapsed = await waitFor(retryText);
  assert.ok(Math.abs(bounds(collapsed, '×2')[1] - bounds(collapsed, retryText)[1]) <= 1,
    'The error count must start on the same line as the retry notice');
  assert.match(collapsed, /(?:text|content-desc)="[^"]*重试 [^"]*秒后自动重试/);
  assert.ok(!collapsed.includes('本次回复曾出现连接中断。'));
  await screenshot(`${label}-collapsed`);
  await tap('×2');
  await waitFor('本次回复曾出现连接中断。');
  await screenshot(`${label}-expanded`);
  await tap('×2');
  await tap('查看报错详情');
  await waitFor('unexpected status 502');
  await screenshot(`${label}-retry-details`);
  await emit('item/completed', { item: { id: 'empty', type: 'reasoning', summary: ['连接恢复，继续检查。'] } });
  await waitFor('unexpected status 502');
  await tap('关闭报错详情');
  const recovered = await waitFor('现已恢复');
  assert.ok(!recovered.includes(retryText));
  assert.ok(!recovered.includes('unexpected status 502'));
  await screenshot(`${label}-recovered`);
  await emit('error', { willRetry: true,
    error: { message: 'Selected model is at capacity. Please try a different model.' } });
  const capacityText = '当前模型繁忙，请换个模型重试。';
  const capacity = await waitFor(capacityText);
  assert.ok(bounds(capacity, capacityText)[1] < bounds(capacity, '查看任务计划')[1]);
  await screenshot(`${label}-capacity-at-message-boundary`);
  await emit('item/completed', { item: { id: 'answer', type: 'agentMessage', phase: 'final_answer',
    text: '已恢复，继续处理。' } });
  const resumed = await waitFor('已恢复，继续处理。');
  assert.ok(resumed.includes(capacityText));
}
async function checkInterruption(label) {
  const key = 'client.proxyWebSocket.interrupted';
  const notice = '连接中断，无法确认请求是否已执行。请先检查对话，再决定是否重试。';
  const error = { eventId: 'socket-error', occurredAtMs: new Date(2026, 11, 26, 23, 2, 41).getTime(),
    message: JSON.stringify({ type: 'error', status: 400, error: {
    message: key, code: 'upstream_disconnected', proxy_reason: 'service_restart',
  } }) };
  await emit('error', { willRetry: false, error });
  await emit('turn/completed', { turn: { id: 'scoped-error', status: 'failed', error, items: [],
    connectionRetry: { errorId: error.eventId, attempt: 5, retryAtMs: Date.now() + 10_000 } } });
  const waiting = await waitFor('停止自动重试');
  assert.ok(waiting.includes('连接暂时中断，Codex 正在重试…'));
  assert.ok(!waiting.includes(notice) && !waiting.includes('任务未完成'));
  await screenshot(`${label}-automatic`);
  await tap('停止自动重试', waiting);
  await waitFor('重试');
  const failed = await waitFor(notice);
  assert.ok(failed.includes('查看报错详情'));
  assert.ok(!failed.includes(key));
  await delay(400);
  await screenshot(`${label}-interrupted`);
  await tap('查看报错详情');
  await waitFor('关闭报错详情');
  const details = await waitFor('服务重启时连接中断');
  assert.ok(!details.includes(key) && !details.includes('service_restart'));
  await delay(400);
  await screenshot(`${label}-details`);
  await tap('关闭报错详情');
  await waitFor(notice);
  await tap('打开聊天列表');
  await tap('新聊天');
  const fresh = await waitFor('想一起完成什么');
  assert.ok(!fresh.includes(notice));
}
async function checkScale(scale, mode) {
  await adb('shell', 'am', 'force-stop', app);
  await post('reset');
  await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
  await adb('shell', 'cmd', 'uimode', 'night', mode === 'dark' ? 'yes' : 'no');
  await adb('shell', 'am', 'start', '-W', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
  await openFixtureChat();
  await post('chat-event', { method: 'turn/started', params: { threadId: 'demo-chat',
    turn: { id: 'scoped-error', status: 'inProgress', items: [
      { id: 'question', type: 'userMessage', text: '检查连接。' },
      ...socketTest ? [] : [
        { id: 'before', type: 'agentMessage', phase: 'commentary', text: '这是报错前的处理过程。' },
        { id: 'command', type: 'commandExecution', command: 'git status', status: 'completed', exitCode: 0 },
      ],
    ], plan: socketTest ? [] : [{ step: '检查项目修改', status: 'inProgress' }] } } });
  const label = `android-${mode}-font-${scale}`;
  if (socketTest) return checkInterruption(label);
  await checkTimeline(label);
  await post('chat-event', failure);
  const failed = await waitFor('本次回复遇到问题，已中断。');
  assert.ok(failed.includes('查看报错详情'));
  assert.ok(!failed.includes('unexpected status 502'));
  assert.ok(bounds(failed, '本次回复遇到问题，已中断。')[1] < bounds(failed, '查看任务计划')[1]);
  await screenshot(`${label}-failure-in-conversation`);
  await tap('打开聊天列表');
  await tap('新聊天');
  await waitFor('想一起完成什么');
  await post('chat-event', failure);
  await delay(400);
  const fresh = await hierarchy(adb);
  assert.ok(fresh.includes('新聊天'));
  assert.ok(!fresh.includes('unexpected status 502'));
  assert.ok(!fresh.includes('本次回复遇到问题'));
  assert.ok(!fresh.includes('查看报错详情'));
  await screenshot(`${label}-new-chat-clean`);
}

await mkdir(output, { recursive: true });
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
const originalNight = (await adb('shell', 'cmd', 'uimode', 'night')).split(':').at(-1).trim();
try {
  await prepareHierarchy({ adb, output });
  const apk = process.env.REQUEST_ERROR_APK;
  assert.ok(apk, 'Set REQUEST_ERROR_APK to the isolated fixture APK');
  await adb('install', '-r', ...(socketTest ? [] : ['-g']), apk);
  await adb('reverse', 'tcp:15370', 'tcp:15370');
  for (const mode of ['dark', 'light']) for (const scale of ['1.0', '1.3']) await checkScale(scale, mode);
  console.log(socketTest ? 'PASS Android WebSocket interruption, details and navigation at 1.0 and 1.3'
    : 'PASS Android: anchored errors, recovery, details and clean new chats in both themes at 1.0 and 1.3');
} finally {
  await adb('shell', 'settings', 'put', 'system', 'font_scale', originalScale);
  await adb('shell', 'cmd', 'uimode', 'night', originalNight);
  await adb('shell', 'am', 'force-stop', app);
}
