import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';

const exec = promisify(execFile);
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to a physical Android device');
const app = 'com.codexswitch.mobile.discoverysshtest';
const output = fileURLToPath(new URL('../.codex-tmp/discovery-ssh-editor-android/', import.meta.url));
const adb = async (...args) => (await exec('adb', ['-s', serial, ...args], {
  encoding: 'utf8', timeout: 30_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
})).stdout.trim();

async function nodes() {
  const xml = await hierarchy(adb);
  await writeFile(`${output}/latest.xml`, xml);
  assert.ok(xml.includes(`package="${app}"`), 'The isolated test app must remain in front');
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(value => [value[1], value[2]])));
}
async function find(label) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const matches = (await nodes()).filter(node => node.text === label || node['content-desc'] === label
      || node['content-desc']?.includes(label));
    const node = matches.find(value => value.clickable === 'true') ?? matches[0];
    if (node) return node;
    await delay(400);
  }
  throw new Error(`Missing ${label}`);
}
async function tap(label) {
  const node = await find(label);
  const [left, top, right, bottom] = [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
  await adb('shell', 'input', 'tap', String((left + right) >> 1), String((top + bottom) >> 1));
  await delay(400);
}
async function input(label, value) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await nodes();
    const field = current.find(node => node.class === 'android.widget.EditText' && node['content-desc'] === label
      && node.bounds !== '[0,0][0,0]');
    if (field) {
      const [left, top, right, bottom] = [...field.bounds.matchAll(/\d+/g)].map(item => Number(item[0]));
      await adb('shell', 'input', 'tap', String((left + right) >> 1), String((top + bottom) >> 1));
      await delay(500);
      await adb('shell', 'input', 'keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_A');
      // Debug Android builds interpret two rapidly injected R keys as Reload.
      for (const character of value) {
        await adb('shell', 'input', 'text', character); await delay(300);
      }
      await delay(500);
      const entered = (await nodes()).find(node => node.class === 'android.widget.EditText'
        && node['content-desc'] === label);
      assert.equal(entered?.text, value, `Entered ${label}`);
      // Submit the single-line field. Back can dismiss the whole sheet with a hardware keyboard.
      await adb('shell', 'input', 'keyevent', 'KEYCODE_ENTER'); await delay(400);
      return;
    }
    const view = current.filter(node => node.scrollable === 'true').at(-1);
    assert.ok(view, `Scrollable form for ${label}`);
    const [left, top, right, bottom] = [...view.bounds.matchAll(/\d+/g)].map(item => Number(item[0]));
    await adb('shell', 'input', 'swipe', String((left + right) >> 1), String(bottom - 30),
      String((left + right) >> 1), String(top + 30), '300');
  }
  throw new Error(`Missing input ${label}`);
}
async function verifyEditor(scale) {
  await tap('新建'); await find('连接名称（可选）');
  await screenshot(`android-light-ssh-create-${scale}`);
  await input('连接名称（可选）', 'Dev01');
  await input('IP 或主机名', 'new.test'); await input('用户名', 'dev');
  await tap('保存');
  await find('连接配置未能保存到账号，请重试。');
  await screenshot(`android-light-ssh-save-error-${scale}`);
  await tap('保存'); await find('编辑 Dev01');
  await tap('编辑 Dev01'); await find('编辑 SSH 连接');
  await input('连接名称（可选）', 'Cancelled');
  await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await find('编辑 Dev01');
  await tap('编辑 Saved on Discovery'); await find('编辑 SSH 连接');
  await input('连接名称（可选）', 'Saved02');
  await screenshot(`android-light-ssh-edit-${scale}`);
  await tap('保存'); await find('编辑 Saved02');
  await tap('DARK'); await tap('编辑 Key server'); await find('编辑 SSH 连接');
  await input('连接名称（可选）', 'Key03');
  await screenshot(`android-dark-ssh-edit-key-${scale}`);
  await tap('保存'); await find('编辑 Key03');
  await screenshot(`android-dark-ssh-updated-list-${scale}`);
  await tap('Key03'); await tap('本机'); await find('远程文件浏览');
  await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await tap('LIGHT');
  console.log(`PASS Android add, retry, cancel, edit and preserved private key at scale ${scale}`);
}
async function screenshot(name) {
  const { stdout } = await exec('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], {
    encoding: 'buffer', windowsHide: true, maxBuffer: 16 * 1024 * 1024,
  });
  await writeFile(`${output}/${name}.png`, stdout);
}
async function verifyFileRetry(scale, theme) {
  await tap('远程文件浏览');
  const message = await find('文件操作失败，请检查权限和连接。');
  const retry = await find('重试');
  const bounds = node => [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
  const [left, , right, bottom] = bounds(message);
  const [buttonLeft, top, buttonRight, buttonBottom] = bounds(retry);
  assert.ok(top >= bottom && top - bottom < (buttonBottom - top) / 2);
  assert.ok(Math.abs(left + right - buttonLeft - buttonRight) <= 2);
  await screenshot(`android-${theme}-ssh-retry-${scale}`);
  await tap('重试'); await find('hello.txt');
  assert.ok(!(await nodes()).some(node => node.text === '重试'));
  await screenshot(`android-${theme}-ssh-files-${scale}`);
  await tap('关闭文件浏览器'); await find('远程文件浏览');
}
async function revealSshEntry() {
  await find('发现');
  const list = (await nodes()).find(node => node.class === 'android.widget.ScrollView' && node.scrollable === 'true');
  if (list) {
    const [left, top, right, bottom] = [...list.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
    const center = String((left + right) >> 1);
    await adb('shell', 'input', 'swipe', center, String(bottom - 40), center, String(top + 40), '350');
    await delay(500);
  }
  await find('SSH');
}

async function scrollToLast(title, label) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const visible = await nodes();
    const viewport = visible.find(node => node.scrollable === 'true' && node['content-desc'] === title)
      ?? visible.filter(node => node.scrollable === 'true').at(-1);
    assert.ok(viewport, `Scrollable list for ${title}`);
    const [left, top, right, bottom] = [...viewport.bounds.matchAll(/\d+/g)].map(item => Number(item[0]));
    const last = visible.find(node => node['content-desc']?.includes(label));
    const lastBottom = last && Number([...last.bounds.matchAll(/\d+/g)][3][0]);
    if (lastBottom && lastBottom < bottom && lastBottom > top) return;
    const x = String((left + right) >> 1);
    await adb('shell', 'input', 'swipe', x, String(bottom - 50), x, String(top + 50), '300');
    await delay(650);
  }
  throw new Error(`${label} is not fully visible`);
}

async function checkDeviceSelection(scale, theme) {
  const capture = state => screenshot(`android-${theme}-ssh-${state}-${scale}`);
  const back = () => adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await adb('shell', 'am', 'force-stop', app);
  await adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', `sshfixture://${theme}`,
    '-n', `${app}/com.codexswitch.mobile.MainActivity`);
  await revealSshEntry();
  await capture('discover');
  await tap('SSH'); await find('Saved on Discovery');
  await capture('list');
  await tap('Saved on Discovery');
  const local = await find('本机');
  assert.match(local['content-desc'], /直连/);
  assert.equal((await find('离线电脑')).enabled, 'false');
  await capture('devices');
  await tap('刷新设备列表');
  await scrollToLast('选择设备', '离线电脑');
  await capture('last');
  await back(); await find('编辑 Saved on Discovery');
  await tap('Saved on Discovery');
  await input('搜索主机', 'macOS');
  await find('另一台电脑');
  assert.ok(!(await nodes()).some(item => item['content-desc']?.includes('我的工作电脑')));
  await capture('search');
  await back(); await find('编辑 Saved on Discovery');
  await tap('Saved on Discovery'); await tap('我的工作电脑');
  await capture('waiting'); await back(); await delay(2100);
  await find('编辑 Saved on Discovery');
  assert.ok(!(await nodes()).some(item => item['content-desc']?.includes('终端')));
  await tap('Saved on Discovery'); await tap('另一台电脑');
  await find('远程文件浏览'); await find('另一台电脑');
  await capture('computer');
  await tap('终端连接选项'); await find('Saved on Discovery');
  await capture('terminal-menu');
  await scrollToLast('已保存的连接', '管理 SSH 连接');
  await capture('terminal-menu-last');
  await back(); await find('远程文件浏览');
  await tap('终端连接选项'); await tap('Saved on Discovery');
  await find('选择设备'); await capture('terminal-picker'); await tap('本机');
  await find('远程文件浏览'); await find('本机');
  await capture('direct');
  await tap('终端连接选项'); await find('管理 SSH 连接');
  await capture('direct-menu');
  await back(); await find('远程文件浏览');
  await back(); await find('编辑 Saved on Discovery');
  await capture('sessions');
  await tap('另一台电脑'); await find('远程文件浏览'); await find('另一台电脑');
  if (theme === 'light') await verifyFileRetry(scale, theme);
  await back(); await tap('返回发现'); await revealSshEntry();
  console.log(`PASS Android device selection, cancel, search, refresh, retained sessions at ${scale} in ${theme}`);
}

async function verify(scale) {
  await adb('shell', 'am', 'start', '-W', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
  await revealSshEntry();
  await screenshot(`android-light-discover-${scale}`);
  await tap('SSH'); await find('Saved on Discovery'); await find('Key server');
  await screenshot(`android-light-ssh-list-${scale}`);
  await verifyEditor(scale);
  await tap('Saved02'); await tap('本机'); await find('远程终端'); await find('切换横屏');
  await screenshot(`android-light-ssh-terminal-${scale}`);
  await verifyFileRetry(scale, 'light');
  await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await find('Saved02');
  await tap('Password server'); await tap('本机'); await find('密码');
  await screenshot(`android-light-ssh-login-${scale}`);
  await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await find('Saved02');
  await tap('DARK');
  await screenshot(`android-dark-ssh-list-${scale}`);
  await tap('EMPTY'); await find('还没有保存的连接');
  await screenshot(`android-dark-ssh-empty-${scale}`);
  await tap('ERROR'); await find('无法读取已保存的 SSH 连接，请检查网络后刷新。');
  await screenshot(`android-dark-ssh-error-${scale}`);
  await tap('SAVED'); await find('Saved02');
  await find('新建');
  assert.ok(!(await nodes()).some(node => node['content-desc'] === '选择电脑'));
  await tap('Saved02'); await tap('本机'); await find('远程终端');
  await screenshot(`android-dark-ssh-direct-${scale}`);
  await verifyFileRetry(scale, 'dark');
  await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await tap('返回发现'); await revealSshEntry();
  console.log(`PASS Android discovery, saved terminal, login, empty, error, offline, back at scale ${scale}`);
}

await mkdir(output, { recursive: true });
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
try {
  await prepareHierarchy({ adb, output });
  for (const scale of [1, 1.3]) {
    // Android applies font changes asynchronously. Don't reload Fabric during a cold launch.
    await adb('shell', 'am', 'force-stop', app);
    await adb('shell', 'settings', 'put', 'system', 'font_scale', String(scale));
    await delay(1800);
    assert.equal(Number(await adb('shell', 'settings', 'get', 'system', 'font_scale')), scale);
    if (process.env.SSH_PICKER_ONLY !== '1') await verify(scale);
    for (const theme of ['light', 'dark']) await checkDeviceSelection(scale, theme);
  }
} catch (error) { await screenshot('failure'); throw error; }
finally {
  await adb('shell', 'am', 'force-stop', app);
  if (originalScale === 'null') await adb('shell', 'settings', 'delete', 'system', 'font_scale');
  else await adb('shell', 'settings', 'put', 'system', 'font_scale', originalScale);
}
