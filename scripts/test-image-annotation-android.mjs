import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';

const run = promisify(execFile);
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to the physical test device.');
const app = 'com.codexswitch.mobile.imageannotationtest';
const output = fileURLToPath(new URL('../.codex-tmp/image-annotation-android/', import.meta.url));
const adb = async (...args) => (await run('adb', ['-s', serial, ...args], {
  timeout: 60_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
})).stdout.trim();

async function nodes() {
  const xml = await hierarchy(adb);
  await writeFile(path.join(output, 'latest.xml'), xml);
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attribute => [attribute[1], attribute[2]])));
}
const matches = (node, label) => typeof label === 'function' ? label(node) : node['content-desc'] === label || node.text === label
  // Android's hierarchy dump omits the accessible name on some WebView toggle buttons.
  || (label === '裁剪' && node['resource-id'] === 'crop')
  || (label === '标注文字' && node['resource-id'] === 'inline-text');
async function find(label) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const node = (await nodes()).find(entry => matches(entry, label));
    if (node) return node;
    await delay(250);
  }
  throw new Error(`Missing Android control: ${label}`);
}
const bounds = node => [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
async function foreground() {
  const windows = await adb('shell', 'dumpsys', 'window');
  assert.ok(windows.split('\n').some(line => line.includes('mCurrentFocus=') && line.includes(app)),
    'Another app took focus; do not inject input into it.');
}
async function tap(label) {
  const target = await find(label);
  assert.equal(target.enabled, 'true', `Control is disabled: ${label}`);
  const [left, top, right, bottom] = bounds(target);
  await foreground();
  await adb('shell', 'input', 'tap', String((left + right) >> 1), String((top + bottom) >> 1));
  await delay(250);
}
async function capture(name) {
  await foreground();
  await adb('shell', 'screencap', '-p', '/sdcard/image-annotation-fixture.png');
  await adb('pull', '/sdcard/image-annotation-fixture.png', path.join(output, `${name}.png`));
}
async function verifyActions() {
  const labels = ['取消', '重置', '撤销', '裁剪', '完成'];
  const entries = await nodes();
  const buttons = labels.map(label => {
    const node = entries.find(entry => matches(entry, label));
    assert.ok(node, `Missing action: ${label}`);
    return bounds(node);
  });
  buttons.forEach((box, index) => {
    assert.ok(Math.abs(box[1] - buttons[0][1]) <= 2, 'Actions must share one row');
    if (index) assert.ok(box[0] > buttons[index - 1][0], 'Actions must retain their requested order');
  });
  assert.ok(!entries.some(node => node.text === '图片标注' || node.text === '画笔粗细'));
}
async function draw() {
  const [left, top, right, bottom] = bounds(await find('图片标注画布'));
  const point = ratio => [left + (right - left) * ratio, top + (bottom - top) * ratio]
    .map(value => String(Math.round(value)));
  await foreground();
  await adb('shell', 'input', 'swipe', ...point(0.25), ...point(0.65), '450');
  assert.equal((await find('撤销')).enabled, 'true');
}
async function crop(label) {
  await tap('裁剪');
  const [left, top, right, bottom] = bounds(await find('调整裁剪框右下角'));
  const [x, y, width, height] = bounds(await find('图片标注画布'));
  await capture(`${label}-crop-ready`);
  await foreground();
  await adb('shell', 'input', 'swipe', String((left + right) >> 1), String((top + bottom) >> 1),
    String(Math.round(x + (width - x) * 0.7)), String(Math.round(y + (height - y) * 0.7)), '500');
  const area = bounds(await find('移动裁剪框'));
  const startX = (area[0] + area[2]) >> 1;
  const startY = (area[1] + area[3]) >> 1;
  await foreground();
  await adb('shell', 'input', 'swipe', String(startX), String(startY),
    String(startX + 30), String(startY + 30), '400');
  await capture(`${label}-crop-adjusted`);
  await tap('完成裁剪');
  await capture(`${label}-cropped`);
  await tap('撤销');
  await capture(`${label}-crop-undone`);
  await tap('裁剪');
  await find('调整裁剪框右边缘');
  const edge = bounds(await find('调整裁剪框右边缘'));
  await foreground();
  await adb('shell', 'input', 'swipe', String((edge[0] + edge[2]) >> 1), String((edge[1] + edge[3]) >> 1),
    String(((edge[0] + edge[2]) >> 1) - 100), String((edge[1] + edge[3]) >> 1), '400');
  await tap('完成裁剪');
}
async function verifyText(label) {
  const prefix = '2026';
  const text = prefix + '1111111111'.repeat(12);
  const annotation = node => node['content-desc']?.startsWith(text) || node.text?.startsWith(text);
  await tap('文字');
  const [left, top, right, bottom] = bounds(await find('图片标注画布'));
  await foreground();
  await adb('shell', 'input', 'tap', String(Math.round(left + (right - left) * .8)),
    String(Math.round(top + (bottom - top) * .3)));
  await find('标注文字');
  await capture(`${label}-text-empty-caret`);
  await adb('shell', 'input', 'text', prefix);
  await find(node => node['resource-id'] === 'inline-text' && node.text === prefix);
  await capture(`${label}-text-typing-caret`);
  await adb('shell', 'input', 'text', text.slice(prefix.length));
  await capture(`${label}-text-single-line-keyboard`);
  await adb('shell', 'input', 'keyevent', '66');
  await adb('shell', 'input', 'text', '22222');
  await capture(`${label}-text-explicit-newline`);
  await tap('完成');
  const original = await find(annotation);
  assert.ok((original.text + original['content-desc']).includes('22222'));
  await tap(annotation);
  await find('标注文字');
  await adb('shell', 'input', 'text', 'CANCELED');
  await tap('取消');
  const retained = await find(annotation);
  assert.ok(!(retained.text + retained['content-desc']).includes('CANCELED'));
  const [x1, y1, x2, y2] = bounds(retained);
  await foreground();
  await adb('shell', 'input', 'swipe', String((x1 + x2) >> 1), String((y1 + y2) >> 1),
    String(((x1 + x2) >> 1) - 30), String(((y1 + y2) >> 1) + 70), '450');
  const moved = bounds(await find(annotation));
  assert.ok(moved[1] > y1 + 15, 'Touch drag must move the text instead of opening its editor.');
  await capture(`${label}-text-moved`);
  await tap('撤销');
  await tap('完成');
  await find('saved-image');
  const size = await find(node => node['content-desc']?.startsWith('saved-size '));
  const [width, height] = size['content-desc'].match(/\d+/g).map(Number);
  assert.ok(width > height, 'The saved long line must expand the image horizontally.');
  await capture(`${label}-text-saved`);
  await tap('open-editor');
  await find('图片标注画布');
}
async function verifyScale(scale) {
  await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
  await adb('shell', 'am', 'force-stop', app);
  await adb('shell', 'am', 'start', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
  await find('open-editor');
  if (scale === '1.3') await tap('toggle-theme');
  const label = `android-${scale === '1.3' ? 'dark' : 'light'}-font${scale}`;
  await tap('open-editor');
  await find('图片标注画布');
  await verifyActions();
  await capture(`${label}-ready`);
  await verifyText(label);
  await tap('取消');
  await find('open-editor');
  await tap('open-editor');
  await find('图片标注画布');
  await draw();
  await capture(`${label}-drawing`);
  await tap('重置');
  await tap('撤销');
  await capture(`${label}-restored`);
  await crop(label);
  await tap('完成');
  await find('saved-image');
  await capture(`${label}-saved`);
  await tap('open-editor');
  await find('图片标注画布');
  await foreground();
  await adb('shell', 'input', 'keyevent', '4');
  await find('open-editor');
  console.log(`Android annotation layout and actions passed at font scale ${scale}.`);
}

await mkdir(output, { recursive: true });
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
await prepareHierarchy({ adb, output });
try {
  for (const scale of ['1.0', '1.3']) await verifyScale(scale);
} finally {
  await adb('shell', 'settings', 'put', 'system', 'font_scale', originalScale);
  await adb('shell', 'am', 'force-stop', app);
}
