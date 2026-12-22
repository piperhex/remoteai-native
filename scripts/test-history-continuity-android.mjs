// Run against the isolated APK from scripts/fixtures/history-continuity.init.gradle.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to the test device');
const app = 'com.codexswitch.mobile.historycontinuitytest';
const activity = `${app}/com.codexswitch.mobile.MainActivity`;
const args = process.argv.slice(2);
const multipleTurns = args.includes('--multiple-turns');
const output = path.resolve(args.find(arg => !arg.startsWith('--')) ?? '.codex-tmp/history-continuity');
const exec = promisify(execFile);
const adb = async (...args) => (await exec('adb', ['-s', serial, ...args], {
  windowsHide: true, timeout: 30000, maxBuffer: 12 * 1024 * 1024, encoding: 'buffer',
})).stdout;

async function screen() {
  const file = '/data/local/tmp/history-continuity.xml';
  await adb('shell', 'uiautomator', 'dump', file);
  const xml = (await adb('exec-out', 'cat', file)).toString();
  assert.ok(xml.includes(`package="${app}"`), 'Only interact with the history test app');
  const rows = [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attr => [attr[1], attr[2]])));
  const list = rows.find(row => row.class === 'android.widget.ScrollView');
  assert.ok(list, 'Chat list is visible');
  const [left, top, right, bottom] = list.bounds.match(/\d+/g).map(Number);
  const positions = new Map();
  for (const row of rows) {
    const number = row.text.match(/第 (\d+) 条已完成/);
    if (!number) continue;
    const [, y, , end] = row.bounds.match(/-?\d+/g).map(Number);
    if (end - y > 10 && end > top && y < bottom) positions.set(Number(number[1]), y);
  }
  return { x: Math.round((left + right) / 2), top, height: bottom - top, positions,
    interrupted: xml.includes('已中断'), fileChange: xml.includes('demo.ts'),
    first: xml.includes('请按顺序检查'), latest: xml.includes('已汇总全部录制记录') && !xml.includes('回到底部'),
    live: xml.includes('收到新的回复。') };
}

function verifyMovement(previous, positions, distance, height) {
  assert.ok(positions.size, 'A numbered reply should remain visible while paging');
  if (!previous) return;
  // Allow a short fling after lifting. A lost anchor moves a whole extra reply even when no number is missed.
  const maxTravel = Math.abs(distance) + height * 0.1;
  const shared = [...positions.keys()].filter(id => previous.has(id));
  assert.ok(shared.length, 'Consecutive swipes should keep a reply in view');
  for (const id of shared) {
    const moved = (positions.get(id) - previous.get(id)) * Math.sign(distance);
    assert.ok(moved >= -2 && moved <= maxTravel, `Reply ${id} moved ${moved}px during a ${Math.abs(distance)}px swipe`);
  }
}

async function capturePage(direction, page, seen, done) {
  let name;
  if (done) name = direction === 'older' ? 'first' : 'end';
  else if (!seen.size) name = 'start';
  else if (page.positions.has(6)) {
    assert.equal(page.interrupted, multipleTurns, 'Only separate stopped turns have a mid-history error');
    assert.ok(!page.fileChange, 'The file change belongs after the last reply');
    if (!seen.has(6) || (page.positions.has(5) && page.positions.has(7))) name = 'middle';
  }
  if (name) {
    const file = path.join(output, `android-${direction}-${name}.png`);
    await writeFile(file, await adb('exec-out', 'screencap', '-p'));
  }
}

async function read(direction) {
  const seen = new Set();
  const older = direction === 'older';
  let previous;
  for (let index = 0; index < 40; index++) {
    const page = await screen();
    const { x, top, height, positions, first, latest } = page;
    const from = Math.round(top + height * (older ? 0.32 : 0.68));
    const to = Math.round(top + height * (older ? 0.68 : 0.32));
    const replies = [...positions.keys()];
    console.log(direction, index, replies.join(','), first, latest);
    verifyMovement(previous, positions, to - from, height);
    previous = positions;
    const done = older ? first : latest;
    await capturePage(direction, page, seen, done);
    for (const reply of older ? replies.reverse() : replies) seen.add(reply);
    if (done) {
      const expected = Array.from({ length: 12 }, (_, i) => i + 1);
      assert.deepEqual([...seen], older ? expected.reverse() : expected);
      return;
    }
    await adb('shell', 'input', 'swipe', String(x), String(from), String(x), String(to), '750');
    await delay(350);
  }
  assert.fail(`Could not reach the end of the ${direction} history`);
}

await mkdir(output, { recursive: true });
const scenario = multipleTurns
  ? ['-a', 'android.intent.action.VIEW', '-d', 'history-test://turns'] : [];
await adb('shell', 'am', 'start', '-W', '-S', '-n', activity, ...scenario);
await delay(2500);
await read('older');
await read('newer');
await adb('shell', 'am', 'start', '-W', '--activity-single-top', '-n', activity,
  '-a', 'android.intent.action.VIEW', '-d', 'history-test://reply');
await delay(600);
assert.ok((await screen()).live, 'The next reply is visible without another swipe');
await writeFile(path.join(output, 'android-live.png'), await adb('exec-out', 'screencap', '-p'));
