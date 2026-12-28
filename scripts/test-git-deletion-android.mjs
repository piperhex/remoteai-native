import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium, expect } from '@playwright/test';

const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Select the physical test device with ANDROID_SERIAL');
const app = 'com.codexswitch.mobile.gitworkflows';
const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, '.codex-tmp/git-delete-android');
const run = promisify(execFile);
const execute = async (...args) => (await run('adb', ['-s', serial, ...args], {
  encoding: 'buffer', timeout: 60_000, windowsHide: true, maxBuffer: 12 * 1024 * 1024,
})).stdout;
const adb = async (...args) => (await execute(...args)).toString('utf8').trim();
const shell = (...args) => adb('shell', ...args);

async function foreground() {
  const focus = (await shell('dumpsys', 'window')).split('\n').find(line => line.includes('mCurrentFocus='));
  assert.ok(focus?.includes(app + '/'), 'The isolated Git fixture must be in the foreground');
}
async function screen() {
  await foreground();
  const xml = await adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
  const nodes = [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attr => [attr[1], attr[2]])))
    .filter(node => node.package === app);
  await writeFile(path.join(output, 'latest.json'), JSON.stringify(nodes, null, 2));
  return nodes;
}
const labels = node => [node.text, node['content-desc']].filter(Boolean);
const bounds = node => node.bounds.match(/\d+/g).map(Number);
async function input(...args) {
  await foreground();
  await shell('input', ...args.map(String));
  await delay(400);
}
async function find(label, scroll = false) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const nodes = await screen();
    const match = nodes.find(node => {
      if (!labels(node).includes(label)) return false;
      // Android can still expose the next virtual row with empty or inverted bounds.
      const [left, top, right, bottom] = bounds(node);
      return right > left && bottom - top >= (scroll ? 44 : 1);
    });
    if (match) return match;
    if (!scroll) continue;
    const list = nodes.filter(node => node.scrollable === 'true').at(-1);
    if (!list) continue;
    const [left, top, right, bottom] = bounds(list);
    const x = (left + right) >> 1;
    await input('swipe', x, bottom - 50, x, top + 50, 500);
  }
  throw new Error('Missing Git control ' + label);
}
async function press(label, hold = false) {
  const node = await find(label, hold);
  assert.notEqual(node.enabled, 'false');
  const [left, top, right, bottom] = bounds(node);
  const point = [(left + right) >> 1, (top + bottom) >> 1];
  if (hold) await input('swipe', ...point, ...point, 760);
  else await input('tap', ...point);
}
async function capture(name, contents, ...expected) {
  await foreground();
  await writeFile(path.join(output, name + '.png'), await execute('exec-out', 'screencap', '-p'));
  for (const text of expected) assert.ok(contents.includes(text), name + ' missing ' + text);
}

// Android accessibility may omit the WebView's portaled menu. Read it from the isolated debug
// document and use real device input for the long presses, taps and system back button.
async function documentControls(page) {
  const view = await expectWebView();
  const [left, top, right] = bounds(view);
  const ratio = (right - left) / await page.evaluate(() => innerWidth);
  const button = name => page.getByRole('button', { name, exact: true });
  const tree = page.getByRole('tree');
  const tap = async (label, hold = false) => {
    const target = hold ? button(label) : button(label).or(page.getByRole('menuitem', { name: label, exact: true }));
    if (hold && !await target.count()) {
      const box = await tree.boundingBox();
      const x = Math.round(left + (box.x + box.width / 2) * ratio);
      const y = Math.round(top + box.y * ratio);
      await input('swipe', x, y + Math.round(box.height * ratio) - 45, x, y + 45, 470);
    }
    await expect(target).toBeVisible();
    await target.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const box = await target.boundingBox();
    const x = Math.round(left + (box.x + box.width / 2) * ratio);
    const y = Math.round(top + (box.y + box.height / 2) * ratio);
    if (hold) await input('swipe', x, y, x, y, 810);
    else await input('tap', x, y);
  };
  return { tap, text: () => page.locator('body').innerText(), check: async () => {
    await expect(page.getByRole('tab', { name: '提交', exact: true })).toHaveAccessibleDescription('4 个文件');
    await expect(button('查看 docs/guide.md')).toHaveCount(0);
  }, kept: async () => {
    await tree.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(button('查看 draft.md').locator('.git-status')).toHaveText('AD');
  } };
}
async function expectWebView() {
  const view = (await screen()).find(node => node.class === 'android.webkit.WebView');
  assert.ok(view, 'Missing Git WebView');
  return view;
}

async function verifyDocument(scale) {
  await press('Delete');
  await find('展开或收起 docs');
  const pid = (await shell('pidof', app)).split(' ')[0];
  const port = await adb('forward', 'tcp:0', 'localabstract:webview_devtools_remote_' + pid);
  let browser;
  try {
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, { noDefaults: true });
    const page = browser.contexts()[0].pages()[0];
    await verify('android', scale, await documentControls(page));
    await expect(page.getByRole('tree')).toBeHidden();
  } finally {
    await browser?.close();
    await adb('forward', '--remove', 'tcp:' + port);
  }
}

async function verify(mode, scale, { tap, text, check, kept }) {
  const prefix = mode + (scale === '1.0' ? '-light-default-' : '-dark-large-');
  const shot = async (state, ...labels) => capture(prefix + state, await text(), ...labels);
  await tap('展开或收起 docs', true);
  await shot('folder-menu', '删除文件夹内改动文件');
  await tap('删除文件夹内改动文件');
  await shot('folder-confirm', 'docs/guide.md', '将同时取消暂存', 'docs/manual.md', '将保留暂存版本');
  if (mode === 'legacy') await tap('取消');
  else await input('keyevent', 'KEYCODE_BACK');
  await tap('查看 docs/guide.md', true);
  await tap('删除文件');
  await shot('added-confirm', 'docs/guide.md', '将同时取消暂存');
  await tap('确认删除');
  await check();
  await shot('added-removed', '文件已删除');
  await tap('查看 draft.md', true);
  await tap('删除文件');
  await shot('edited-confirm', 'draft.md', '将保留暂存版本');
  await tap('确认删除');
  await kept();
  await shot('edited-kept', '文件已删除', 'draft.md', 'AD');
  await input('keyevent', 'KEYCODE_BACK');
  await find('Delete');
  console.log('PASS ' + prefix + 'long press, cancel, deletion, staging and back');
}

await mkdir(output, { recursive: true });
const original = await shell('settings', 'get', 'system', 'font_scale');
try {
  await adb('install', '-r', path.join(root, 'android/app/build-git-workflows/outputs/apk/debug/app-debug.apk'));
  for (const scale of ['1.0', '1.3']) {
    await shell('settings', 'put', 'system', 'font_scale', scale);
    await shell('am', 'force-stop', app);
    await shell('am', 'start', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
    await find('Git · ' + scale);
    await press(scale === '1.0' ? 'Light' : 'Dark');
    await verifyDocument(scale);
    await press('Legacy delete');
    await verify('legacy', scale, { tap: press, text: async () => (await screen()).flatMap(labels).join('\n'),
      check: () => find('改动 4'), kept: () => find('查看 draft.md', true) });
  }
} finally {
  if (original === 'null') await shell('settings', 'delete', 'system', 'font_scale');
  else await shell('settings', 'put', 'system', 'font_scale', original);
  await shell('am', 'force-stop', app);
}
