import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to the intended Android test device.');
const scales = (process.env.CLI_UI_FONT_SCALES ?? '1.0,1.3').split(',');
const settingsOnly = process.env.CLI_UI_SETTINGS_ONLY === '1';
const gesturesOnly = process.env.CLI_UI_GESTURES_ONLY === '1';
const controlsOnly = process.env.CLI_UI_CONTROLS_ONLY === '1';
const inputOnly = process.env.CLI_UI_INPUT_ONLY === '1';
assert.ok(scales.length > 0 && scales.every(scale => ['1.0', '1.3'].includes(scale)),
  'CLI_UI_FONT_SCALES must contain 1.0, 1.3, or both separated by a comma.');
const app = 'com.codexswitch.mobile.cliguitest';
const output = path.join(root, '.codex-tmp/cli-gui-evidence');
const apk = path.join(root, 'android/app/build-cli-gui/outputs/apk/release/app-release.apk');
const adb = async (...args) => {
  const timeout = args[0] === 'install' ? 180_000 : args.includes('uiautomator') ? 60_000 : 30_000;
  const pending = exec('adb', ['-s', serial,
    ...(args[0] === 'shell' ? ['shell', '-n', ...args.slice(1)] : args)], {
    windowsHide: true, timeout,
    encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
  });
  pending.child.stdin.end();
  return (await pending).stdout.trim();
};
async function hierarchy() {
  const result = await adb('shell', 'uiautomator', 'runtest', '/system/framework/android.test.base.jar',
    '/data/local/tmp/native-cli-hierarchy.jar', '-c', 'dev.remoteai.testing.NativeCliHierarchy#testDump');
  assert.ok(result.includes('OK (1 test)'), result);
  return adb('exec-out', 'cat', '/data/local/tmp/native-cli.xml');
}
async function prepareHierarchy() {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
  assert.ok(sdk, 'Set ANDROID_HOME to the Android SDK directory.');
  const build = path.join(output, 'hierarchy');
  await mkdir(build, { recursive: true });
  const platform = path.join(sdk, 'platforms/android-35');
  const libraries = ['android.jar', 'uiautomator.jar', 'optional/android.test.base.jar'].map(file => path.join(platform, file));
  const binary = name => process.env.JAVA_HOME
    ? path.join(process.env.JAVA_HOME, 'bin', name + (process.platform === 'win32' ? '.exe' : '')) : name;
  await exec(binary('javac'), ['--release', '8', '-encoding', 'UTF-8', '-cp', libraries.join(path.delimiter),
    '-d', build, path.join(root, 'scripts/fixtures/NativeCliHierarchy.java')]);
  const jar = path.join(build, 'native-cli-hierarchy.jar');
  await exec(binary('java'), ['-cp', path.join(sdk, 'build-tools/35.0.0/lib/d8.jar'), 'com.android.tools.r8.D8',
    ...libraries.flatMap(file => ['--lib', file]), '--output', jar,
    path.join(build, 'dev/remoteai/testing/NativeCliHierarchy.class'),
    path.join(build, 'dev/remoteai/testing/NativeCliHierarchy$NativeTextField.class')]);
  await adb('shell', 'mkdir', '-p', '/data/local/tmp/local/tmp');
  await adb('push', jar, '/data/local/tmp/native-cli-hierarchy.jar');
}
async function waitFor(label, present = true) {
  let lastError;
  for (let attempt = 0; attempt < 25; attempt++) {
    let xml;
    try { xml = await hierarchy(); }
    catch (error) { lastError = error; await delay(400); continue; }
    await writeFile(path.join(output, 'latest.xml'), xml);
    const found = typeof label === 'string' ? xml.includes(label) : label.test(xml);
    if (found === present) return xml;
    await delay(400);
  }
  assert.fail(`${present ? 'Missing' : 'Still visible'} native control: ${label}. ${lastError ?? ''}`);
}
async function tap(label, long = false) {
  await waitFor(label);
  // Native modal dismissal can expose controls before the slide animation stops intercepting taps.
  await delay(500);
  const xml = await waitFor(label);
  const nodes = [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(value => [value[1], value[2]])));
  const node = nodes.find(value => typeof label === 'string'
    ? value.text === label || value['content-desc'] === label : label.test(value['content-desc'] ?? ''));
  assert.ok(node, `Missing exact native control: ${label}`);
  const [left, top, right, bottom] = [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
  const x = String((left + right) >> 1), y = String((top + bottom) >> 1);
  await adb('shell', 'input', ...(long ? ['swipe', x, y, x, y, '650'] : ['tap', x, y]));
}
async function screenshot(name) {
  await delay(500);
  await adb('shell', 'screencap', '-p', '/sdcard/cli-gui-evidence.png');
  await adb('pull', '/sdcard/cli-gui-evidence.png', path.join(output, `${name}.png`));
}
async function checkPicker(current) {
  const xml = await waitFor('content-desc="Gemini GUI"');
  for (const engine of ['Codex GUI', 'Claude GUI', 'Gemini GUI']) {
    const selected = engine === current;
    const row = xml.match(new RegExp(`<node\\b[^>]*content-desc="${engine}"[^>]*>`))?.[0] ?? '';
    assert.ok(row.includes(`checked="${selected}"`) && row.includes('enabled="true"'), engine);
  }
  assert.ok(!xml.includes('当前对话使用的 CLI 已固定'));
  assert.ok(!xml.includes('text="选择 CLI"'));
}
async function revealSettingsOptions() {
  const xml = await hierarchy();
  const bounds = xml.match(/scrollable="true"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  assert.ok(bounds, 'Chat settings must retain a scrollable content area.');
  const [left, top, right, bottom] = bounds.slice(1).map(Number);
  const x = Math.round((left + right) / 2);
  await adb('shell', 'input', 'swipe', String(x), String(Math.round(top + (bottom - top) * 0.8)),
    String(x), String(Math.round(top + (bottom - top) * 0.3)), '350');
}
async function enterMessage(target = 'composer', value) {
  await waitFor(target === 'folder' ? '名称' : target === 'edit' ? '编辑消息内容' : '聊天消息');
  const result = await adb('shell', 'uiautomator', 'runtest', '/system/framework/android.test.base.jar',
    '/data/local/tmp/native-cli-hierarchy.jar', '-e', 'target', target, ...(value ? ['-e', 'value', value] : []),
    '-c', 'dev.remoteai.testing.NativeCliHierarchy#testEnterMessage');
  assert.ok(result.includes('OK (1 test)'), result);
}
async function installFixture() {
  const packages = await adb('shell', 'pm', 'list', 'packages', app);
  const installed = packages.split(/\r?\n/).includes(`package:${app}`)
    ? (await adb('shell', 'pm', 'path', app)).replace(/^package:/, '').trim() : '';
  const hash = createHash('sha256').update(await readFile(apk)).digest('hex');
  if (installed && (await adb('shell', 'sha256sum', installed)).startsWith(hash)) return;
  console.log('Installing isolated native CLI fixture');
  await adb('install', '--no-streaming', '-r', apk);
}
async function openSettings() {
  const composer = await waitFor(/聊天设置/);
  assert.ok(!composer.includes('content-desc="选择 CLI"'), 'CLI selection belongs only in chat settings');
  await tap(/聊天设置/);
  const settings = await waitFor('content-desc="选择 CLI"');
  const account = settings.indexOf('content-desc="切换账户"');
  const cli = settings.indexOf('content-desc="选择 CLI"');
  assert.ok(account >= 0 && cli > account, 'CLI selection follows the account in chat settings');
}
async function checkUnifiedSettings(prefix, engine) {
  await openSettings();
  const initial = await waitFor('text="上下文');
  assert.ok(!initial.includes('text="Model B"'), 'Models belong in the nested picker, not the main settings sheet.');
  await screenshot(`${prefix}-${engine}-settings`);
  await revealSettingsOptions();
  await screenshot(`${prefix}-${engine}-settings-options`);
  await tap('设置模型');
  await waitFor('text="Model B"');
  await screenshot(`${prefix}-${engine}-models`);
  await tap('Model B');
  await tap('设置模型'); await tap('Model A');
  const restored = await waitFor('content-desc="高"');
  assert.ok(!restored.includes('text="Model B"'), 'Choosing a model returns to the compact settings sheet.');
  await adb('shell', 'input', 'keyevent', '4');
}
async function checkProjects(prefix, engine) {
  await tap('选择项目'); await waitFor('新建项目');
  await tap('Remote AI');
  await tap('选择项目'); await waitFor('Remote AI');
  await screenshot(`${prefix}-${engine}-projects`);
  await tap('未归属项目');
  await waitFor('text="未选择项目"');
}
async function checkSwipes(prefix, state) {
  console.log(`${prefix}: checking ${state} swipes`);
  const swipe = async right => {
    // Fixed steps preserve move events even if the emulator briefly stalls during injection.
    const result = await adb('shell', 'uiautomator', 'runtest', '/system/framework/android.test.base.jar',
      '/data/local/tmp/native-cli-hierarchy.jar', '-e', 'direction', right ? 'right' : 'left',
      '-c', 'dev.remoteai.testing.NativeCliHierarchy#testSwipe');
    assert.ok(result.includes('OK (1 test)'), result);
    await delay(500);
  };
  await swipe(true);
  await waitFor('整理测试计划');
  await screenshot(`${prefix}-${state}-right-drawer`);
  await swipe(false);
  await waitFor('text="整理测试计划"', false);
  await swipe(false);
  await waitFor('content-desc="active-tab-accounts"');
  await screenshot(`${prefix}-${state}-left-accounts`);
  await tap('chat-tab');
  await waitFor(/聊天设置/);
  console.log(`${prefix}: ${state} swipes passed`);
}
async function checkSentInput(prefix, engine, index) {
  console.log(`${prefix}: checking ${engine} send ${index}`);
  await enterMessage();
  await waitFor('text="Check project"');
  if (index === 1) {
    await adb('shell', 'input', 'keyevent', '4');
    await tap('发送消息');
  } else {
    await tap('聊天消息');
    await adb('shell', 'input', 'keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_ENTER');
  }
  await waitFor('更新项目说明');
  await screenshot(`${prefix}-${engine}-sent-${index}-cleared`);
  const xml = await waitFor(/text=""[^>]*class="android.widget.EditText"/);
  const field = xml.match(/<node\b[^>]*class="android.widget.EditText"[^>]*>/)?.[0];
  assert.ok(field?.includes('text=""'), 'Sending clears the actual native editor before showing its hint.');
  await tap('允许这一次');
  await waitFor('已完成项目检查。');
  console.log(`${prefix}: ${engine} send ${index} cleared`);
}
async function checkGestures(prefix) {
  if (!inputOnly) await checkSwipes(prefix, 'codex-empty');
  for (const engine of ['claude', 'gemini']) {
    await openSettings(); await tap('选择 CLI');
    await tap(engine === 'claude' ? 'Claude GUI' : 'Gemini GUI');
    await waitFor('聊天消息');
    if (!inputOnly) await checkSwipes(prefix, `${engine}-empty`);
    await checkSentInput(prefix, engine, 1);
    await checkSentInput(prefix, engine, 2);
    if (!inputOnly) await checkSwipes(prefix, `${engine}-conversation`);
    await tap('打开聊天列表'); await tap('新聊天'); await waitFor('聊天消息');
  }
}
async function dismissKeyboard() {
  if ((await adb('shell', 'dumpsys', 'input_method')).includes('mInputShown=true')) {
    await adb('shell', 'input', 'keyevent', '4');
  }
}

async function createProject(name) {
  await tap('选择项目'); await tap('新建项目'); await tap('Projects');
  await tap('新建文件夹'); await enterMessage('folder', name);
  await waitFor(`text="${name}"`);
  await tap('确定'); await waitFor('/Projects/' + name);
  await tap('使用此文件夹'); await waitFor('text="' + name + '"');
}

async function sendMessage(message, engine) {
  await enterMessage('composer', message);
  await waitFor(`text="${message}"`);
  await dismissKeyboard();
  await tap('发送消息');
  if (engine === 'Codex') await waitFor('Codex 已接着完成检查。');
  else { await tap('允许这一次'); await waitFor('允许这一次', false); }
}

async function editClaudeMessage(prefix) {
  await sendMessage('请总结最近的改动。', 'Claude');
  await openSettings(); await revealSettingsOptions();
  await tap('自动批准文件编辑');
  await waitFor(/content-desc="自动批准文件编辑"[^>]*checked="true"/);
  await screenshot(prefix + '-claude-access');
  await adb('shell', 'input', 'keyevent', '4');
  const xml = await waitFor('content-desc="编辑消息"');
  assert.equal(xml.match(/content-desc="编辑消息"/g)?.length, 1);
  await tap('编辑消息');
  await enterMessage('edit', '请总结改动并列出测试。');
  await waitFor('text="请总结改动并列出测试。"');
  await dismissKeyboard();
  await screenshot(prefix + '-claude-edit');
  await tap('发送'); await tap('允许这一次');
  await waitFor('允许这一次', false);
  const updated = await waitFor('text="请总结改动并列出测试。"');
  assert.ok(updated.includes('text="请检查项目。"') && !updated.includes('text="请总结最近的改动。"'));
  await screenshot(prefix + '-claude-updated');
}

async function checkConversationControls(prefix) {
  for (const engine of ['Claude', 'Gemini', 'Codex']) {
    await openSettings(); await tap('选择 CLI'); await tap(engine + ' GUI');
    const name = engine + 'Project';
    await createProject(name);
    console.log(prefix, 'created', name);
    await sendMessage('请检查项目。', engine);
    if (engine === 'Claude') await editClaudeMessage(prefix);
    await tap('打开聊天列表'); await tap('新聊天');
    await tap('选择项目');
    const projects = await waitFor('/Projects/' + name);
    assert.equal(projects.split(`content-desc="${name}"`).length - 1, 1);
    await screenshot(prefix + '-' + engine.toLowerCase() + '-projects');
    await tap(name); await waitFor(`text="${name}"`);
    await tap('选择项目'); await tap('未归属项目');
    await waitFor('text="未选择项目"');
    console.log(prefix, engine, 'conversation controls verified');
  }
}

async function check(scale) {
  const prefix = `android-${scale === '1.0' ? 'light' : 'dark'}-font-${scale}`;
  console.log(`Checking ${prefix}`);
  await adb('shell', 'am', 'force-stop', app);
  await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
  await adb('shell', 'am', 'start', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
  await waitFor(/聊天设置/);
  if (controlsOnly) return checkConversationControls(prefix);
  if (gesturesOnly || inputOnly) { await checkGestures(prefix); return; }
  await openSettings();
  await screenshot(`${prefix}-codex-settings`);
  if (settingsOnly) {
    await revealSettingsOptions();
    await screenshot(`${prefix}-codex-settings-options`);
  }
  await tap('选择 CLI'); await waitFor('Gemini GUI');
  await screenshot(`${prefix}-selector`);
  await tap('Claude GUI'); await waitFor('聊天消息');
  await checkProjects(prefix, 'claude');
  await checkUnifiedSettings(prefix, 'claude');
  await openSettings(); await tap('选择 CLI'); await tap('Gemini GUI'); await waitFor('聊天消息');
  await checkProjects(prefix, 'gemini');
  await checkUnifiedSettings(prefix, 'gemini');
  await openSettings(); await tap('选择 CLI'); await tap('Claude GUI'); await waitFor('聊天消息');
  console.log(`${prefix}: selection and settings passed`);
  if (settingsOnly) return;
  await enterMessage();
  await waitFor('text="Check project"');
  await adb('shell', 'input', 'keyevent', '4');
  await tap('发送消息'); await waitFor('更新项目说明');
  await waitFor('text="Check project"');
  await screenshot(`${prefix}-claude-approval`);
  console.log(`${prefix}: exact message and approval passed`);
  await tap('允许这一次'); await waitFor('已完成项目检查。');
  await openSettings();
  await tap('选择 CLI'); await checkPicker('Claude GUI');
  await screenshot(`${prefix}-switch`);
  await tap('Gemini GUI');
  await waitFor('聊天消息'); await waitFor('已完成项目检查。');
  await enterMessage(); await waitFor('text="Check project"');
  await adb('shell', 'input', 'keyevent', '4');
  await tap('发送消息'); await tap('允许这一次');
  await waitFor('Gemini 已完成项目检查。');
  await screenshot(`${prefix}-to-gemini`);
  await openSettings(); await tap('选择 CLI'); await tap('Codex GUI');
  await waitFor('聊天消息');
  await enterMessage(); await waitFor('text="Check project"');
  await adb('shell', 'input', 'keyevent', '4');
  await tap('发送消息');
  await waitFor('Codex 已接着完成检查。');
  await screenshot(`${prefix}-to-codex`);
  await openSettings();
  await tap('设置当前对话的上下文容量');
  await waitFor('text="128"');
  await screenshot(`${prefix}-codex-context`);
  await tap('取消');
  await waitFor('content-desc="选择 CLI"');
  await adb('shell', 'input', 'keyevent', '4');
  await waitFor('聊天消息');
  await tap('打开聊天列表'); await waitFor('整理测试计划');
  await screenshot(`${prefix}-history-list`);
  await tap('整理测试计划'); await waitFor('已检查项目结构');
  await screenshot(`${prefix}-gemini-history`);
  await enterMessage();
  await waitFor('text="Check project"');
  await adb('shell', 'input', 'keyevent', '4');
  await tap('发送消息'); await waitFor('删除待发送消息');
  await screenshot(`${prefix}-gemini-queue`);
  await tap('编辑待发送消息');
  await waitFor('删除待发送消息', false);
  await waitFor('text="Check project"');
  await tap('打开聊天列表'); await tap('检查项目结构', true); await waitFor('归档');
  await screenshot(`${prefix}-long-press`);
  await adb('shell', 'input', 'keyevent', '4');
  await tap('Codex 历史对话'); await openSettings();
  await tap('选择 CLI'); await checkPicker('Codex GUI');
  await screenshot(`${prefix}-codex-existing-picker`);
  console.log(`${prefix}: history, engine switching and long press passed`);
}

await mkdir(output, { recursive: true });
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
try {
  await adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
  await adb('shell', 'wm', 'dismiss-keyguard');
  await prepareHierarchy();
  await installFixture();
  for (const scale of scales) await check(scale);
  let scenario = 'selection, settings, messages, approvals, history and long press';
  if (settingsOnly) scenario = 'settings';
  if (gesturesOnly) scenario = 'swipes and native input clearing';
  if (controlsOnly) scenario = 'conversation controls';
  if (inputOnly) scenario = 'native input clearing';
  console.log(`PASS native CLI ${scenario} at scales ${scales}`);
} finally {
  await adb('shell', 'settings', 'put', 'system', 'font_scale', originalScale);
  await adb('shell', 'am', 'force-stop', app);
}
