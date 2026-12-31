// Build e2e/project-picker.init.gradle and install its isolated debug APK before running.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { enterBrowserText, prepareBrowserInput } from './browser-test-input-android.mjs';

const app = 'com.codexswitch.mobile.projectpickertest';
const deviceJar = '/data/local/tmp/git-project-input-' + randomUUID() + '.jar';
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Choose the Android test device with ANDROID_SERIAL');
const output = process.env.GIT_PROJECT_ARTIFACTS ?? path.resolve('.codex-tmp/git-project');
const run = promisify(execFile);
const execute = async (...args) => (await run('adb', ['-s', serial, ...args], {
  encoding: 'buffer', timeout: 45_000, windowsHide: true, maxBuffer: 12 * 1024 * 1024,
})).stdout;
const shell = async (...args) => (await execute('shell', ...args)).toString().trim();
const adb = async (...args) => (await execute(...args)).toString();
const focus = async () => {
  const current = (await shell('dumpsys', 'window')).split('\n').find(row => row.includes('mCurrentFocus='));
  assert.ok(current?.includes(app + '/'), 'Only interact with the isolated Git project fixture');
};
const nodes = async () => {
  await focus();
  const xml = (await execute('exec-out', 'uiautomator', 'dump', '/dev/tty')).toString();
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attr => [attr[1], attr[2]])))
    .filter(node => node.package === app);
};
const input = async (...args) => {
  await focus();
  await shell('input', ...args.map(String));
  await delay(460);
};
async function tap(label, field = false, last = false) {
  const find = items => items.filter(item => (item['content-desc'] === label || item.text === label
    || item['content-desc']?.startsWith(label + ', '))
    && (!field || item.class === 'android.widget.EditText')).at(last ? -1 : 0);
  let items = await nodes();
  let found = find(items);
  if (!found && items.some(item => item.text === '新建 Git 项目')) {
    const [width, height] = (await shell('wm', 'size')).match(/\d+/g).slice(-2).map(Number);
    await input('swipe', Math.round(width / 2), Math.round(height * .43),
      Math.round(width / 2), Math.round(height * .80), 360);
    items = await nodes();
    found = find(items);
  }
  if (!found) throw Error('Missing ' + label + ' among ' + items.map(item =>
    item['content-desc'] || (item.password === 'false' && item.text)).filter(Boolean).join(' / '));
  const [left, top, right, bottom] = found.bounds.match(/\d+/g).map(Number);
  await input('tap', Math.floor((left + right) / 2), Math.floor((top + bottom) / 2));
}
async function visible(label) {
  const items = await nodes();
  assert.ok(items.some(node => [node['content-desc'], node.text].includes(label)), 'Missing ' + label);
}
async function text(label, value) {
  await tap(label, true);
  await enterBrowserText(adb, value, app, deviceJar);
  await input('keyevent', 'ENTER');
}
async function shot(name) {
  await focus();
  await writeFile(path.join(output, name + '.png'), await execute('exec-out', 'screencap', '-p'));
  console.log(name);
}
async function start() {
  await shell('am', 'start', '-W', '-S', '-n', app + '/com.codexswitch.mobile.MainActivity');
  await delay(1800);
  await focus();
}
async function scrollToLastRepository() {
  for (let attempt = 0; attempt < 5; attempt++) {
    const items = await nodes();
    const list = items.find(item => item['content-desc'] === '仓库来源' && item.scrollable === 'true');
    assert.ok(list, 'the account repository list can scroll');
    const [left, top, right, bottom] = list.bounds.match(/\d+/g).map(Number);
    const last = items.find(item => item['content-desc'] === '加载更多仓库');
    if (last) {
      const [, y1, , y2] = last.bounds.match(/\d+/g).map(Number);
      if (y1 >= top && y2 <= bottom && y2 - y1 > 56) return;
    }
    const x = Math.round((left + right) / 2);
    await input('swipe', x, bottom - 36, x, top + 24, 160);
    await delay(650);
  }
  throw Error('The final repository action was not visible inside the list');
}
async function checkSelection(label, name) {
  await tap('选择项目');
  const list = (await nodes()).find(item => item.scrollable === 'true');
  if (list) {
    const [left, top, right, bottom] = list.bounds.match(/\d+/g).map(Number);
    const x = Math.round((left + right) / 2);
    await input('swipe', x, bottom - 50, x, top + 50, 280);
  }
  await visible(label);
  await shot(name);
}
async function selectRepository(prefix) {
  await tap('选择项目');
  await tap('新建 Git 项目');
  await tap('GitHub');
  await text('个人访问令牌', 'fixture');
  await shot(prefix + 'list');
  await scrollToLastRepository();
  await shot(prefix + 'more');
  await tap('加载更多仓库');
  await text('搜索仓库', 'atlas');
  await tap('studio/atlas-android');
  await shot(prefix + 'repos');
  await tap('克隆仓库', false, true);
  await shot(prefix + 'progress');
  await delay(1500);
  await checkSelection('atlas-android', prefix + 'selected');
  await tap('新建 Git 项目');
  await tap('创建空仓库');
  await text('项目目录', 'D:/projects/example');
  await shot(prefix + 'init');
  await tap('创建仓库');
  await checkSelection('example', prefix + 'created');
  await input('keyevent', 'BACK');
}
async function legacyConnectionTest(prefix) {
  await tap('测试连接');
  await visible('连接已断开，请重新连接后查看结果。');
  await visible('刷新状态');
  await shot(prefix + 'legacy-test-interrupted');
  for (const percent of ['42%', '84%']) {
    await tap('刷新状态');
    await visible('正在接收对象 · ' + percent);
  }
  await tap('刷新状态');
  await visible('连接成功，可以访问此仓库。');
  assert.ok(!(await nodes()).some(node => node['content-desc'] === '刷新状态'));
  await shot(prefix + 'legacy-test-verified');
}
async function reconnectProject(prefix) {
  const connect = async state => {
    await focus();
    await shell('am', 'start', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity',
      '-a', 'android.intent.action.VIEW', '-d', 'project-picker://connection/' + state);
    await delay(550);
  };
  await connect('offline');
  await visible('连接已断开，请重新连接后查看结果。');
  const controls = await nodes();
  for (const action of ['刷新状态', '取消']) {
    assert.ok(controls.some(node => node['content-desc'] === action && node.enabled === 'false'), action);
  }
  await shot(prefix + 'legacy-offline');
  await connect('online');
}
async function legacyProject(prefix, scenario) {
  await tap('选择项目');
  await tap('新建 Git 项目');
  await text('仓库地址', 'https://example.org/studio/legacy-' + scenario + '.git');
  await tap('克隆仓库', false, true);
  await visible('刷新状态');
  await visible('取消');
  if (scenario === 'reconnect') {
    assert.ok((await nodes()).some(node => node.text?.startsWith('连接中断')));
    await shot(prefix + 'legacy-interrupted');
    await tap('刷新状态');
    await visible('正在接收对象 · 42%');
    await shot(prefix + 'legacy-recovered');
  } else {
    await visible('正在接收对象 · 42%');
    await shot(prefix + 'legacy-running');
    await reconnectProject(prefix);
    await visible('正在接收对象 · 84%');
    await shot(prefix + 'legacy-refreshed');
  }
  await tap('取消');
  await visible('操作已取消。');
  await shot(prefix + 'legacy-' + scenario + '-cancelled');
  if (scenario === 'reconnect') await legacyConnectionTest(prefix);
  await input('keyevent', 'BACK');
  await visible('选择项目');
}
async function journey(scale, light) {
  const prefix = 'android-' + (light ? 'light' : 'dark') + '-' + scale + '-';
  await start();
  if (light) await tap('明亮');
  if (process.env.GIT_REPOSITORIES_ONLY) return selectRepository(prefix);
  await legacyProject(prefix, 'slow');
  await legacyProject(prefix, 'reconnect');
  if (process.env.GIT_LEGACY_ONLY) return;
  await tap('选择项目');
  await shot(prefix + 'menu');
  await tap('新建 Git 项目');
  await shot(prefix + 'clone');
  await tap('创建空仓库');
  await shot(prefix + 'empty');
  await tap('克隆仓库');
  await tap('GitHub');
  await shot(prefix + 'github');
  await tap('GitLab');
  await shot(prefix + 'gitlab');
  await tap('仓库地址');
  await text('仓库地址', 'https://github.com/studio/private.git');
  await tap('测试连接');
  await visible('未获授权。请检查登录信息和仓库访问权限后重试。');
  await shot(prefix + 'login');
  await text('访问令牌或密码', 'fixture');
  await tap('测试连接');
  await visible('连接成功，可以访问此仓库。');
  await shot(prefix + 'verified');
  await input('keyevent', 'BACK');
  await tap('选择项目');
  await tap('新建 Git 项目');
  await text('仓库地址', 'git@gitlab.com:studio/atlas.git');
  await tap('登录');
  await shot(prefix + 'ssh');
  await tap('测试连接');
  await shot(prefix + 'fingerprint');
  await tap('信任并继续');
  await visible('连接成功，可以访问此仓库。');
  await shot(prefix + 'trusted');
  await input('keyevent', 'BACK');
  await selectRepository(prefix);
}
await mkdir(output, { recursive: true });
assert.ok((await shell('pm', 'path', app)).includes('base.apk'));
const initial = await shell('settings', 'get', 'system', 'font_scale');
try {
  await prepareBrowserInput({ adb, output, deviceJar });
  for (const scale of ['1.0', '1.3']) {
    if (process.env.GIT_FONT && scale !== process.env.GIT_FONT) continue;
    if (scale !== (await shell('settings', 'get', 'system', 'font_scale'))) {
      await shell('settings', 'put', 'system', 'font_scale', scale);
      await delay(1000);
    }
    assert.equal(await shell('settings', 'get', 'system', 'font_scale'), scale);
    if (process.env.GIT_THEME !== 'light') await journey(scale, false);
    if (process.env.GIT_THEME !== 'dark') await journey(scale, true);
  }
} finally {
  if (initial !== (await shell('settings', 'get', 'system', 'font_scale'))) {
    if (initial === 'null') await shell('settings', 'delete', 'system', 'font_scale');
    else await shell('settings', 'put', 'system', 'font_scale', initial);
  }
  await shell('rm', '-f', deviceJar);
}
