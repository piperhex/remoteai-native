import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, '.codex-tmp/chat-history-android');
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to the test device');
const applicationId = 'com.codexswitch.mobile.scrolltest';
const adb = async (...args) => (await exec('adb', ['-s', serial, ...args],
  { encoding: 'utf8', timeout: 30_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true })).stdout;

async function nodes() {
  const xml = await hierarchy(adb);
  await writeFile(path.join(output, 'latest-ui.xml'), xml);
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(value => [value[1], value[2]])));
}

function bounds(node) {
  assert.ok(node, 'Expected view is present');
  return [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
}

function visibleRow(node) {
  const [, top, , bottom] = bounds(node);
  return bottom > top;
}

function requests(tree) {
  const label = tree.find(node => /^History requests \d+$/.test(node.text))?.text;
  assert.ok(label, 'History request counter is visible');
  return Number(label.split(' ').at(-1));
}

async function tap(label) {
  const deadline = Date.now() + 20_000;
  let target;
  do {
    target = (await nodes()).find(node => node.text === label);
    if (!target) await new Promise(resolve => setTimeout(resolve, 200));
  } while (!target && Date.now() < deadline);
  const [left, top, right, bottom] = bounds(target);
  await adb('shell', 'input', 'tap', String((left + right) >> 1), String((top + bottom) >> 1));
}

async function swipe(tree, distance) {
  const [left, top, right, bottom] = bounds(tree.find(node => node.class === 'android.widget.ScrollView'));
  const x = String((left + right) >> 1);
  const y = Math.round(top + (bottom - top) * (distance < 0 ? 0.85 : 0.3));
  await adb('shell', 'input', 'swipe', x, String(y), x, String(y + distance), '700');
}

async function screenshot(name) {
  const { stdout } = await exec('adb', ['-s', serial, 'exec-out', 'screencap', '-p'],
    { encoding: 'buffer', maxBuffer: 16 * 1024 * 1024, windowsHide: true });
  await writeFile(path.join(output, `${name}.png`), stdout);
}

function visibleProgress(tree) {
  return tree.flatMap(node => {
    const match = node.text?.match(/进度记录 (\d+)/);
    if (!match) return [];
    // Android can expose an offscreen heading with reversed clipping bounds.
    return visibleRow(node) ? [Number(match[1])] : [];
  });
}

function atLatest(tree, index) {
  if (!visibleProgress(tree).includes(index) || tree.some(node => node['content-desc'] === '回到底部')) return false;
  const [, , , bottom] = bounds(tree.find(node => node.class === 'android.widget.ScrollView'));
  const last = tree.findLast(node => node['content-desc'] === '复制回复');
  const heading = tree.find(node => node.text === `进度记录 ${index}`);
  return last && bounds(last)[1] > bounds(heading)[3] && bounds(last)[3] < bottom;
}

async function checkForwardHistory() {
  await tap('forward');
  let tree = await nodes();
  const ready = () => visibleProgress(tree).includes(39) && tree.some(node => node['content-desc'] === '回到底部');
  for (let i = 0; i < 10 && !ready(); i++) tree = await nodes();
  assert.ok(visibleProgress(tree).includes(39));
  assert.ok(tree.some(node => node['content-desc'] === '回到底部'));
  await screenshot('forward-reading');
  const seen = new Set();
  for (let step = 0; step < 45; step++) {
    const visible = visibleProgress(tree);
    visible.forEach(value => seen.add(value));
    if (visible.includes(39) && visible.includes(40)) await screenshot('forward-continued');
    if (visible.includes(49) && visible.includes(50)) await screenshot('forward-second');
    if (visible.includes(59) && visible.includes(60)) await screenshot('forward-live');
    if (atLatest(tree, 69)) break;
    const [, top, , bottom] = bounds(tree.find(node => node.class === 'android.widget.ScrollView'));
    await swipe(tree, -Math.round((bottom - top) * 0.55));
    tree = await nodes();
  }
  assert.ok(atLatest(tree, 69), 'Swiping alone brings the full newest response into view');
  for (let n = 39; n < 70; n++) assert.ok(seen.has(n), `Record ${n} was readable during forward pagination`);
  assert.ok(!tree.some(node => node['content-desc'] === '回到底部'));
  await screenshot('forward-latest');
  console.log('PASS: real swipes read every record from 39 through 69 without the shortcut');
  await tap('Start 0');
  for (let i = 0; i < 10 && !atLatest(tree, 70); i++) tree = await nodes();
  assert.ok(atLatest(tree, 70), 'New replies follow automatically after reading to the end');
  await screenshot('forward-following');
  console.log('PASS: the next live reply follows automatically');
}

async function checkShortHistory() {
  await tap('edge');
  let tree = await nodes();
  for (let i = 0; i < 10 && !visibleProgress(tree).includes(68); i++) tree = await nodes();
  assert.deepEqual(visibleProgress(tree), [68]);
  assert.ok(tree.some(node => node['content-desc'] === '回到底部'));
  await screenshot('forward-at-end');
  await swipe(tree, -240);
  for (let i = 0; i < 10 && !atLatest(tree, 69); i++) tree = await nodes();
  assert.ok(atLatest(tree, 69), 'A swipe works even when there is no scroll range');
  await screenshot('forward-rejoined');
  await tap('Start 0');
  for (let i = 0; i < 10 && !atLatest(tree, 79); i++) tree = await nodes();
  await screenshot('forward-short-following');
  assert.ok(atLatest(tree, 79), 'Following resumes even when the last page does not fill the screen');
  console.log('PASS: a short page rejoins the live chat and follows a burst of replies');
}

await mkdir(output, { recursive: true });
await prepareHierarchy({ adb, output });
const focus = (await adb('shell', 'dumpsys', 'activity', 'activities'))
  .match(/topResumedActivity=.* u0 ([\w.$]+\/[\w.$]+)/)?.[1];
try {
  await adb('install', '-r', path.join(root, 'android/app/build/outputs/apk/release/chat-scroll-fixture.apk'));
  await adb('shell', 'am', 'force-stop', applicationId);
  await adb('shell', 'am', 'start', '-W', '-n', `${applicationId}/com.codexswitch.mobile.MainActivity`);
  await checkForwardHistory();
  await checkShortHistory();
  await tap('build-log');
  const log = await nodes();
  const tail = bounds(log.find(node => node.text === 'Build log end'));
  const copy = bounds(log.find(node => node['content-desc'] === '复制消息'));
  const reply = bounds(log.find(node => node.text === 'Reply after build log'));
  // The 44dp copy target sits between the messages and does not scale with the text.
  const whitespace = copy[1] - tail[3] + reply[1] - copy[3];
  assert.ok(copy[1] >= tail[3] && reply[1] >= copy[3] && whitespace < copy[3] - copy[1],
    'The reply follows the last line without empty screens after short code blocks');
  await screenshot('build-log-reply');
  await tap('short');
  let tree = await nodes();
  assert.equal(requests(tree), 0, 'Opening a short chat does not fetch the entire history');
  await screenshot('short-before');
  await swipe(tree, 240);
  tree = await nodes();
  assert.equal(requests(tree), 1, 'A downward pull works directly at the top');
  await screenshot('short-loaded');
  await swipe(tree, 240);
  assert.equal(requests(await nodes()), 1, 'No requests after the history is exhausted');
  console.log('PASS: top-edge pull and history exhaustion');

  await tap('history');
  tree = await nodes();
  assert.equal(requests(tree), 0, 'Opening a long chat stays at its latest message');
  let lastVisible = tree;
  for (let step = 0; step < 35 && requests(tree) === 0; step++) {
    lastVisible = tree;
    await swipe(tree, 480);
    tree = await nodes();
  }
  assert.equal(requests(tree), 1, 'Reading toward the top automatically fetches older history');
  assert.ok(!lastVisible.some(node => node.text === '加载更早的消息'),
    'Prefetch starts before the top loading control enters the viewport');
  // The request count advances before the delayed fixture resolves and FlatList mounts the prepended cells.
  const hasRows = () => tree.some(node => /^(更早|历史)消息 \d+$/.test(node.text) && visibleRow(node));
  for (let attempt = 0; attempt < 8 && !hasRows(); attempt++) tree = await nodes();
  await screenshot('history-prefetched');
  assert.ok(tree.some(node => /^历史消息 \d+$/.test(node.text) && visibleRow(node)),
    'Existing messages remain visible after prepending');
  await tap('collapsed');
  tree = await nodes();
  assert.equal(requests(tree), 0);
  await swipe(tree, 240);
  for (let attempt = 0; attempt < 12 && requests(tree) < 3; attempt++) tree = await nodes();
  assert.equal(requests(tree), 3, 'Collapsed pages continue without another gesture until history is exhausted');
  assert.ok(!tree.some(node => /已加载 \d+ 条历史记录/.test(node.text)), 'No completion notice interrupts reading');
  await screenshot('collapsed-history-loaded');
  await writeFile(path.join(output, 'result.json'), JSON.stringify({ passed: true,
    cases: ['forward pagination', 'short page and live burst', 'build log followed by reply',
      'top-edge pull', 'history exhaustion',
      'automatic prefetch', 'existing messages remain visible', 'collapsed history continues', 'no completion notice'],
  }, null, 2));
  console.log('PASS: automatic history prefetch before reaching the top');
} finally {
  await adb('shell', 'am', 'force-stop', applicationId);
  if (focus && !focus.startsWith(applicationId)) await adb('shell', 'am', 'start', '-W', '-n', focus);
}
