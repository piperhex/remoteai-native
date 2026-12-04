import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { verifyProjectBranches } from '../scripts/verify-project-branches-android.mjs';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, '.codex-tmp/project-picker-android');
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to the intended Android test device');
const app = 'com.codexswitch.mobile.projectpickertest';
const adb = async (...args) => (await exec('adb', ['-s', serial, ...args], {
  encoding: 'utf8', timeout: 60_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024,
})).stdout.trim();
async function nodes() {
  for (let attempt = 0; ; attempt++) {
    try { await adb('shell', 'uiautomator', 'dump', '--windows', '/sdcard/project-picker-layout.xml'); break; }
    catch (error) {
      if (error.code !== 137 || attempt >= 2) throw error;
      await delay(700);
    }
  }
  const xml = await adb('shell', 'cat', '/sdcard/project-picker-layout.xml');
  const display = xml.match(/<display id="0">([\s\S]*?)<\/display>/)?.[1] ?? xml;
  const windows = [...display.matchAll(/<window\b[^>]*\blayer="(\d+)"[^>]*>([\s\S]*?)<\/window>/g)]
    .filter(match => match[2].includes(`package="${app}"`)).sort((a, b) => Number(b[1]) - Number(a[1]));
  const foreground = windows[0]?.[2] ?? display;
  return [...foreground.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attribute => [attribute[1], attribute[2]])))
    .filter(node => node.package === app);
}
async function find(label) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const node = (await nodes()).find(value => value['content-desc'] === label || value.text === label);
    if (node) return node;
  }
  assert.fail(`Missing native label: ${label}`);
}
async function tap(label) {
  const node = await find(label);
  const [left, top, right, bottom] = [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
  await adb('shell', 'input', '-d', '0', 'tap',
    String(Math.round((left + right) / 2)), String(Math.round((top + bottom) / 2)));
}
async function screenshot(name) {
  await adb('shell', 'screencap', '-p', '/sdcard/project-picker-result.png');
  await adb('pull', '/sdcard/project-picker-result.png', path.join(output, `${name}.png`));
}
async function verify(scale) {
  await tap('选择项目');
  await find('未归属项目');
  await screenshot(`choices-dark-${scale}`);
  await tap('新建项目');
  await find('选择项目位置');
  await find('Apps'); await find('当前路径'); await find('使用此文件夹');
  await screenshot(`folders-dark-${scale}`);
  await tap('文档');
  await find('D:/Cloud/Documents');
  await tap('最近');
  assert.equal((await find('使用此文件夹')).enabled, 'false');
  await tap('Workspace');
  await tap('文件夹地址');
  await tap('此电脑');
  assert.equal((await find('使用此文件夹')).enabled, 'false');
  await tap('E:');
  await tap('Workspace');
  await tap('Apps');
  await find('E:/Workspace/Apps');
  await tap('返回上一级');
  await find('Apps');
  await tap('使用此文件夹');
  await tap('选择项目');
  await tap('未归属项目');
  await find('未选择项目');
  await find('保留这条尚未发送的消息');
  await tap('明亮');
  await tap('选择项目');
  await tap('Workspace');
  await tap('选择项目');
  await tap('新建项目');
  await find('Apps');
  await screenshot(`folders-light-${scale}`);
  await tap('关闭新建项目');
  console.log(`PASS: Native folder navigation, shortcuts, recent projects, confirmation and no-project at scale ${scale}`);
}

const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
async function restart() {
  await adb('shell', 'am', 'force-stop', app);
  await adb('shell', 'am', 'start', '--display', '0', '-W', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
}
try {
  await mkdir(output, { recursive: true });
  const apk = process.env.PROJECT_PICKER_APK ?? path.join(root, 'android/app/build-project-picker/outputs/apk/debug/app-debug.apk');
  await adb('install', '-r', apk);
  const scales = process.env.PROJECT_PICKER_FONT_SCALE ? [Number(process.env.PROJECT_PICKER_FONT_SCALE)] : [1, 1.3];
  for (const scale of scales) {
    if (Number(await adb('shell', 'settings', 'get', 'system', 'font_scale')) !== scale) {
      await adb('shell', 'settings', 'put', 'system', 'font_scale', String(scale));
    }
    if (process.argv.includes('--branches')) {
      await verifyProjectBranches({ adb, nodes, find, tap, screenshot, restart }, scale);
    } else { await restart(); await verify(scale); }
  }
  await writeFile(path.join(output, 'result.json'), JSON.stringify({ passed: true, serial, fontScales: scales }));
} catch (error) {
  await screenshot('failure');
  throw error;
} finally {
  if (originalScale === 'null') await adb('shell', 'settings', 'delete', 'system', 'font_scale');
  else await adb('shell', 'settings', 'put', 'system', 'font_scale', originalScale);
  await adb('shell', 'am', 'force-stop', app);
}
