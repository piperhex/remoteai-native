import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium, expect } from '@playwright/test';
import { mobileBlameJourney, mobileDiffJourney } from '../vendor/shared/testing/gitMobileDiffJourney.mts';

const serial = process.env.ANDROID_SERIAL;
const requestedFont = process.env.GIT_DIFF_FONT_SCALE;
const fonts = ['1.0', '1.3'].filter(font => !requestedFont || requestedFont === font);
assert.ok(fonts.length, 'GIT_DIFF_FONT_SCALE must be 1.0 or 1.3');
assert.ok(serial, 'Select the physical test device with ANDROID_SERIAL');
const app = 'com.codexswitch.mobile.gitworkflows';
const root = fileURLToPath(new URL('../', import.meta.url));
const output = process.env.GIT_DIFF_ARTIFACTS || path.join(root, '.codex-tmp/git-diff-android');
const apk = path.join(root, 'android/app/build-git-workflows/outputs/apk/debug/app-debug.apk');
const run = promisify(execFile);
const execute = async (...args) => (await run('adb', ['-s', serial, ...args], {
  encoding: 'buffer', timeout: 90_000, windowsHide: true, maxBuffer: 12 * 1024 * 1024,
})).stdout;
const adb = async (...args) => (await execute(...args)).toString('utf8').trim();
const shell = (...args) => adb('shell', ...args);

async function foreground() {
  // A virtual display can have its own foreground app. Match the same display as the input commands.
  const screens = (await shell('dumpsys', 'window', 'displays')).split(/Display: mDisplayId=/);
  const primary = screens.find(screen => /^0\b/.test(screen));
  const focus = primary?.split('\n').find(line => line.includes('mCurrentFocus='));
  assert.ok(focus?.includes(app + '/'), 'The isolated Git fixture must be in the foreground');
}

async function input(...args) {
  await foreground();
  await shell('input', '-d', '0', ...args.map(value => typeof value === 'number' ? Math.round(value) : value));
  await delay(280);
}

async function find(label) {
  for (let attempt = 0; attempt < 5; attempt++) {
    await foreground();
    const xml = await adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
    const nodes = [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
      [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attr => [attr[1], attr[2]])));
    const node = nodes.find(node => node.package === app
      && [node.text, node['content-desc'], node.class].includes(label));
    if (node) return node.bounds.match(/\d+/g).map(Number);
  }
  throw Error('Git fixture control unavailable ' + label);
}

async function press(label) {
  const [left, top, right, bottom] = await find(label);
  await input('tap', (left + right) / 2, (top + bottom) / 2);
}

async function controls(page, prefix) {
  const [left, top, right] = await find('android.webkit.WebView');
  const viewport = await page.evaluate(() => [innerWidth, innerHeight]);
  const scale = (right - left) / viewport[0];
  const diff = page.locator('.git-diff-modal');
  console.log('WebView', prefix, viewport, 'scale', scale);
  const touch = async (target, hold) => {
    await expect(target).toBeVisible();
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    assert.ok(box);
    const x = left + (box.x + box.width / 2) * scale;
    const y = top + (box.y + box.height / 2) * scale;
    if (hold) await input('swipe', x, y, x, y, 720);
    else await input('tap', x, y);
  };
  const shot = async state => {
    await foreground();
    if (await diff.isVisible()) {
      const body = diff.locator('.ant-modal-body');
      assert.ok(await body.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
    await writeFile(path.join(output, prefix + '-' + state + '.png'), await execute('exec-out', 'screencap', '-p'));
  };
  const swipe = async pane => {
    const box = await pane.boundingBox();
    const x = left + (box.x + box.width * .72) * scale;
    const y = ratio => top + (box.y + box.height * ratio) * scale;
    await input('swipe', x, y(.85), x, y(.12), 300);
  };
  return { tap: target => touch(target, false), hold: target => touch(target, true), shot, swipe, diff };
}

async function verifyBlame(page, prefix) {
  const { tap, hold, shot, diff } = await controls(page, prefix);
  const back = () => input('keyevent', 'KEYCODE_BACK');
  await tap(page.getByRole('button', { name: '查看 config/devServer.js', exact: true }));
  await expect(diff.getByRole('button', { name: '折叠未修改的行', exact: true })).toBeVisible();
  await mobileBlameJourney({ page, diff, tap, hold, shot: name => shot('blame-' + name), back });
  await back();
  await expect(diff).toBeHidden();
  await back();
  await find('Diff');
}

async function verifyFolds(page, { tap, shot, diff }) {
  await tap(page.getByRole('tab', { name: '日志', exact: true }));
  await tap(page.locator('.git-history-row').first());
  await tap(page.locator('.git-commit-file').first());
  const pane = diff.locator('[data-side="unified"]');
  const gap = range => pane.locator('[data-range="' + range + '"] button');
  await expect(gap('32 … 74')).toBeVisible();
  await shot('folded');
  await tap(gap('32 … 74'));
  await expect(gap('36 … 70')).toBeInViewport();
  await expect(gap('36 … 70')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await shot('first');
  await tap(gap('36 … 70'));
  await expect(gap('44 … 62')).toBeInViewport();
  await shot('second');
  await tap(diff.getByRole('button', { name: '统一', exact: true }));
  await tap(page.getByRole('menuitem', { name: '并排', exact: true }));
  const left = diff.locator('[data-side="left"]');
  await tap(left.locator('[data-range="43 … 61"] button'));
  await expect(left.locator('[data-fold]')).toHaveCount(5);
  await expect(left.locator('[data-range="83 … 125"]')).toHaveCount(1);
  await expect(diff.locator('[data-side="right"] [data-line="52"]')).toHaveCount(1);
  await shot('opened');
  await input('keyevent', 'KEYCODE_BACK');
  await expect(diff).toBeHidden();
  await expect(page.locator('.git-commit-file').first()).toContainText('pricing.ts');
  await input('keyevent', 'KEYCODE_BACK');
  await expect(page.locator('.git-history-row').first()).toBeVisible();
}

async function verifyCurrentVersion(page, { tap, shot, diff }) {
  const view = page.getByRole('button', { name: '查看 config/devServer.js', exact: true });
  await tap(view);
  const current = diff.locator('[data-side="unified"][data-editable=true]');
  await expect(diff.getByRole('button', { name: '当前版本', exact: true })).toBeVisible();
  const viewportHeight = () => page.evaluate(() => window.visualViewport?.height ?? innerHeight);
  const fullHeight = await viewportHeight();
  await tap(current.locator('[data-line="6"] code mark'));
  const editor = diff.locator('.cm-content[contenteditable=true]');
  await expect(editor).toBeFocused();
  await expect(editor).not.toHaveCSS('caret-color', 'rgba(0, 0, 0, 0)');
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.insertText('  port: 8181,');
  await expect(diff.locator('.git-diff-edit-status[data-state=saved]')).toBeVisible();
  await expect(editor).toBeFocused();
  await expect(editor).toContainText('port: 8181');
  await expect(diff.locator('.cm-deletedChunk').first()).toContainText('3000');
  await page.keyboard.press('ArrowLeft');
  await shot('autosaved');
  await editor.blur();
  // The soft keyboard resizes the WebView, moving the footer during dismissal.
  await expect.poll(viewportHeight).toBeGreaterThanOrEqual(fullHeight - 1);
  await tap(diff.getByRole('button', { name: '返回差异', exact: true }));
  await expect(current).toContainText('8181');
  await input('keyevent', 'KEYCODE_BACK');
  await expect(diff).toBeHidden();
  await tap(view);
  await expect(current).toContainText('8181');
  await input('keyevent', 'KEYCODE_BACK');
  await expect(diff).toBeHidden();
}

async function verify(page, prefix) {
  const { tap, shot, swipe, diff } = await controls(page, prefix);
  const button = name => page.getByRole('button', { name, exact: true });
  const check = name => page.getByRole('checkbox', { name, exact: true });
  const file = 'config/devServer.js';
  const draft = page.getByRole('textbox', { name: '提交说明', exact: true });
  await expect(button('AI 生成')).toBeEnabled();
  await shot('draft-ready');
  await tap(button('AI 生成'));
  await expect(draft).toHaveValue('feat: 更新 config/devServer.js、config/env.config.js、work/tools/preview.dat');
  await expect(draft).toBeEditable();
  await expect(page.locator('.git-change-tree input:checked')).toHaveCount(0);
  await expect(button('预览提交')).toBeDisabled();
  await expect(button('提交 0 个文件')).toBeDisabled();
  await expect(button('提交并推送')).toBeDisabled();
  await shot('draft-filled');
  await draft.fill('');
  await draft.blur();
  await tap(check('选择 ' + file));
  await expect(diff).toHaveCount(0);
  await tap(button('AI 生成'));
  await expect(draft).toHaveValue('feat: 更新 ' + file);
  await shot('draft-selected');
  await tap(button('查看 ' + file));
  await expect(button('折叠未修改的行')).toBeVisible();
  await expect(diff.locator('.git-diff-position')).toHaveText('1 / 4');
  const unified = diff.locator('[data-side="unified"]');
  await expect(unified).toContainText('8080');
  await shot('unified');
  await tap(check('选择第 1 处改动'));
  await expect(diff).toContainText('已选 2 行');
  await tap(button('下一处改动'));
  await expect(diff.locator('.git-diff-position')).toHaveText('2 / 4');
  await shot('selected');
  await swipe(unified);
  await expect.poll(() => unified.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await tap(button('统一'));
  await tap(page.getByRole('menuitem', { name: '并排', exact: true }));
  await expect(diff.locator('.git-diff-pane')).toHaveCount(2);
  await expect(check('选择新增的第 6 行')).toBeChecked();
  await shot('split');
  await tap(button('改动文件'));
  const picker = page.locator('.git-diff-file-list:visible');
  await expect(picker).toBeInViewport({ ratio: .99 });
  await expect.poll(() => picker.evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0);
  await shot('picker');
  await input('keyevent', 'KEYCODE_BACK');
  await expect(page.locator('.git-diff-file-list:visible')).toHaveCount(0);
  await expect(diff).toBeVisible();
  await input('keyevent', 'KEYCODE_BACK');
  await expect(diff).toBeHidden();
  await expect(draft).toHaveValue('feat: 更新 ' + file);
  await expect(check('选择 ' + file)).toBeChecked();
  await shot('returned');
  await verifyFolds(page, { tap, shot, diff });
  await tap(page.getByRole('tab', { name: '贮藏', exact: true }));
  await tap(button('查看 src/app.ts'));
  await expect(diff.locator('.git-diff-headings')).toContainText('navigation draft');
  await expect(button('保存补丁')).toBeVisible();
  await shot('stash');
  await input('keyevent', 'KEYCODE_BACK');
  await expect(diff).toBeHidden();
  await tap(page.getByRole('tab', { name: '提交', exact: true }));
  await expect(draft).toHaveValue('feat: 更新 ' + file);
  await verifyCurrentVersion(page, { tap, shot, diff });
  await input('keyevent', 'KEYCODE_BACK');
  await find('Diff');
}

async function verifyLargeDiff(page, prefix) {
  const { tap, shot, diff } = await controls(page, prefix);
  await tap(page.getByRole('button', { name: '查看 config/env.config.js', exact: true }));
  await mobileDiffJourney({ page, diff, tap, shot, prefix });
  await input('keyevent', 'KEYCODE_BACK');
  await find('100k');
}

async function verifyResumedCheckout(page, prefix) {
  const { tap, shot } = await controls(page, prefix);
  const modal = page.locator('.git-sync-dialog:visible');
  const footer = modal.locator('.ant-modal-footer');
  const button = (root, name) => root.getByRole('button', { name, exact: true });
  await tap(button(page, '创建或克隆仓库'));
  await tap(button(modal.locator('.git-sync-tabs'), '克隆仓库'));
  const height = await page.evaluate(() => innerHeight);
  const fill = async (field, value) => {
    await field.fill(value);
    await field.blur();
    await expect.poll(() => page.evaluate(() => innerHeight)).toBeGreaterThanOrEqual(height - 1);
  };
  await fill(modal.locator('#git-project-url'), 'https://example.org/studio/legacy-slow.git');
  // System credentials take the older synchronous clone path. Exercise startProject without watch.
  await tap(button(modal, '登录'));
  await fill(modal.getByLabel('用户名', { exact: true }), 'alex');
  await fill(modal.getByLabel('访问令牌或密码', { exact: true }), 'fixture');
  await tap(button(footer, '克隆仓库'));
  await expect(footer).toContainText('42%');
  await input('keyevent', 'KEYCODE_BACK');
  await expect(button(footer, '刷新状态')).toBeEnabled();
  await input('keyevent', 'KEYCODE_HOME');
  // The launcher can receive focus before the WebView actually enters the background.
  await expect.poll(() => page.evaluate(() => document.visibilityState)).toBe('hidden');
  await shell('am', 'start', '--display', '0', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
  await expect(foreground).toPass({ timeout: 5_000 });
  // A duplicate start would show 42% again. A second status read would finish the checkout.
  await expect(footer).toContainText('84%');
  await expect(button(footer, '刷新状态')).toBeInViewport({ ratio: 1 });
  await expect(button(footer, '取消')).toBeInViewport({ ratio: 1 });
  await expect.poll(() => modal.evaluate(element => {
    const { top, bottom } = element.getBoundingClientRect();
    const css = getComputedStyle(document.documentElement);
    const inset = edge => Number.parseFloat(css.getPropertyValue('--git-safe-' + edge));
    return top >= inset('top') - 1 && bottom <= innerHeight - inset('bottom') + 1;
  })).toBe(true);
  await shot('legacy-checkout-resumed');
  await tap(button(footer, '取消'));
  await expect(modal.getByText('操作已取消。')).toBeInViewport();
  await tap(button(footer, '关闭'));
  await input('keyevent', 'KEYCODE_BACK');
  await find('Setup');
}

async function verifyOverflow(page, prefix) {
  const { tap, shot, swipe, diff } = await controls(page, prefix);
  await tap(page.getByRole('button', { name: '查看 config/devServer.js', exact: true }));
  await tap(diff.getByRole('button', { name: '改动文件', exact: true }));
  const picker = page.locator('.git-diff-file-list:visible');
  await expect(picker).toBeInViewport({ ratio: .99 });
  assert.ok(await picker.evaluate(node => node.scrollHeight > node.clientHeight));
  const last = picker.getByRole('button', { name: 'src/generated/item-23.ts', exact: true });
  for (let step = 0; step < 10; step++) {
    if (await picker.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop < 1)) break;
    await swipe(picker);
  }
  await expect(last).toBeInViewport();
  await shot('last-file');
  await tap(last);
  await expect(diff.locator('.git-diff-name')).toHaveAttribute('title', 'src/generated/item-23.ts');
  await input('keyevent', 'KEYCODE_BACK');
  await expect(diff).toBeHidden();
  await input('keyevent', 'KEYCODE_BACK');
  await find('Diff list');
}

async function exercise(font, mode, label, check) {
  await press(label);
  await find('android.webkit.WebView');
  const pid = (await shell('pidof', app)).split(' ')[0];
  assert.match(pid, /^\d+$/);
  const port = await adb('forward', 'tcp:0', 'localabstract:webview_devtools_remote_' + pid);
  let browser;
  try {
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, { noDefaults: true });
    const page = browser.contexts()[0].pages()[0];
    const ready = label === 'Setup' ? page.getByRole('button', { name: '创建或克隆仓库' })
      : page.locator('.git-change-tree');
    await ready.waitFor({ timeout: 15_000 });
    await expect(page.locator('html')).toHaveAttribute('data-theme', mode.toLowerCase());
    await check(page, 'android-' + font + '-' + mode.toLowerCase());
    console.log('PASS', label, mode, font);
  } finally {
    await browser?.close();
    await adb('forward', '--remove', 'tcp:' + port);
  }
}

async function scenario(font, mode) {
  await shell('am', 'force-stop', app);
  await shell('settings', 'put', 'system', 'font_scale', font);
  await shell('am', 'start', '--display', '0', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
  await expect(foreground).toPass({ timeout: 5_000 });
  await find('Git · ' + font);
  await press(mode);
  if (process.env.GIT_DIFF_BLAME_ONLY) return exercise(font, mode, 'Diff', verifyBlame);
  await exercise(font, mode, '100k', verifyLargeDiff);
  if (process.env.GIT_DIFF_LARGE_ONLY) return;
  await exercise(font, mode, 'Diff', verifyBlame);
  await exercise(font, mode, 'Diff', verify);
  await exercise(font, mode, 'Diff list', verifyOverflow);
  await exercise(font, mode, 'Setup', verifyResumedCheckout);
}

await mkdir(output, { recursive: true });
const original = await shell('settings', 'get', 'system', 'font_scale');
const installed = (await shell('pm', 'list', 'packages', app)).split('\n').includes('package:' + app);
assert.ok(!installed, 'A Git fixture is already installed. Use a device without an existing fixture.');
assert.match(await adb('install', apk), /Success/);
try {
  for (const font of fonts) for (const mode of ['Light', 'Dark']) await scenario(font, mode);
} finally {
  if (original === 'null') await shell('settings', 'delete', 'system', 'font_scale');
  else await shell('settings', 'put', 'system', 'font_scale', original);
  await shell('am', 'force-stop', app);
  assert.match(await adb('uninstall', app), /Success/);
}
