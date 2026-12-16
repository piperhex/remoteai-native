import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';

// The parent's notes-android Playwright suite supplies a real browser peer and an isolated account.
const { ANDROID_SERIAL: serial, NOTES_OUTPUT: output, NOTES_PORT: port,
  NOTES_TITLE: title, NOTES_MARKER: marker } = process.env;
assert.ok(serial && output && title && marker && /^\d+$/.test(port));
const app = 'com.codexswitch.mobile.notestest';
const fixture = 'tcp:18427';
const run = promisify(execFile);
const options = { timeout: 30000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
const label = key => zh['client.notes.' + key];
const adb = async (...args) => {
  if (args[0] === 'shell') args.splice(1, 0, '-n');
  return (await run('adb', ['-s', serial, ...args], options)).stdout.trim();
};

async function hasFocus(expected) {
  const windows = await adb('shell', 'dumpsys', 'window');
  return windows.split('\n').some(line => line.includes('mCurrentFocus=') && line.includes(expected + '/'));
}

async function foreground(expected = app) {
  assert.ok(await hasFocus(expected), 'Stop interacting when the expected screen loses focus.');
}

async function screen(expected = app) {
  await foreground(expected);
  let xml;
  try { xml = await hierarchy(adb); }
  catch (error) {
    if (error.message !== 'Hierarchy read did not return XML.') throw error;
    xml = await adb('exec-out', 'cat', '/data/local/tmp/local/tmp/chat-live.xml');
    if (!xml.includes('<hierarchy')) throw error;
  }
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => {
    const node = Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(a => [a[1], a[2]]));
    return { text: node.text, label: node['content-desc'], package: node.package,
      type: node.class, bounds: node.bounds.match(/-?\d+/g).map(Number) };
  }).filter(node => node.package === expected);
}

async function find(name, partial = false) {
  let items;
  for (let attempt = 0; attempt < 10; attempt++) {
    items = await screen();
    const match = items.findLast(item => !item.type?.endsWith('ScrollView') && [item.text, item.label].some(text =>
      partial ? text?.includes(name) : text === name));
    if (match) return match;
    await delay(300);
  }
  console.error(items.map(row => [row.text?.slice(0, 45), row.label?.slice(0, 45), row.type, row.bounds]));
  throw new Error('Missing control ' + name);
}

async function input(...args) {
  await foreground();
  await adb('shell', 'input', ...args.map(String));
  await delay(420);
}

async function tap(name, partial = false) {
  const [l, t, r, b] = (await find(name, partial)).bounds;
  await input('tap', (l + r) >> 1, (t + b) >> 1);
}

async function capture(name) {
  await foreground();
  const { stdout } = await run('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], { ...options, encoding: 'buffer' });
  await writeFile(join(output, 'android-' + name + '.png'), stdout);
  console.log('Captured', name);
}

async function state(query) {
  const response = await fetch('http://127.0.0.1:' + port + '/fixture/state?' + query);
  assert.ok(response.ok);
  return response.json();
}

async function launch(theme, scale) {
  await state('theme=' + theme);
  await adb('shell', 'am', 'force-stop', app);
  await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
  await adb('shell', 'am', 'start', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
  await delay(1500);
  await tap(zh['client.discovery.title']);
  await find(label('title'));
  await capture(theme + '-' + scale + '-discovery');
  await tap(label('title'));
  await find(title);
}

async function dismissKeyboard() {
  if ((await adb('shell', 'dumpsys', 'input_method')).includes('mInputShown=true')) await input('keyevent', '4');
}

async function applyFormats() {
  // Work backwards so a formatted word never changes the offset of the next selection.
  for (const [word, button] of [['雨伞', '删除线'], ['相机', '斜体'], ['南门', '粗体']]) {
    const index = marker.indexOf(word);
    assert.ok(index > 0);
    await input('keyevent', 'KEYCODE_MOVE_HOME', ...Array(index).fill('KEYCODE_DPAD_RIGHT'));
    for (let i = 0; i < word.length; i++) await input('keycombination', 'KEYCODE_SHIFT_LEFT', 'KEYCODE_DPAD_RIGHT');
    if (button !== '粗体') await tap('更多', true);
    await tap(button, true);
  }
  await input('keyevent', 'KEYCODE_MOVE_HOME');
  await dismissKeyboard();
  await capture('light-1.0-inline');
}

const source = '**南门**出发，带上*相机*和~~雨伞~~';
const toggleView = () => input('keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_SLASH');
const customView = () => input('keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_SHIFT_LEFT', 'KEYCODE_M');

async function shortcuts() {
  await tap('切换编辑模式', true);
  await tap(label('shortcuts'));
  await find(label('shortcutReset'));
  await dismissKeyboard();
}

async function checkShortcuts() {
  await toggleView();
  await dismissKeyboard();
  await find(source, true);
  await capture('light-1.0-source');
  await toggleView();
  await dismissKeyboard();
  await find('Weekend', true);
  assert.ok(!(await screen()).some(item => item.text?.includes(source)));
  await capture('light-1.0-shortcut-rich');
  await shortcuts();
  await capture('light-1.0-shortcut-defaults');
  await customView();
  await find('Ctrl+Shift+M', true);
  await capture('light-1.0-shortcut-custom');
  await tap(label('shortcutSave'));
  await tap('Weekend', true);
  await customView();
  await dismissKeyboard();
  await find(source, true);
}

async function secondHeader() {
  const { type, bounds: [l, t, r, b], text } = await find('col2', true);
  if (type !== 'android.widget.EditText') return { x: (l + r) >> 1, y: (t + b) >> 1 };
  // Android WebView can expose the entire editable document as a single accessibility node.
  // Use the toolbar height to convert CSS pixels, accounting for Vditor's initial blank paragraph.
  const [, top, , bottom] = (await find('更多', true)).bounds;
  const density = (bottom - top) / 40;
  const font = 16 * Number(await adb('shell', 'settings', 'get', 'system', 'font_scale'));
  const blank = text.split('col1')[0].includes('&#10;') ? font * 1.8 + 16 : 0;
  const x = Math.round(l + density * (16 + 1.5 * (2 * font + 26)));
  const y = Math.round(t + density * (16 + blank + font * .9 + 6));
  assert.ok(x < r && y < b);
  return { x, y };
}

async function tableMenu(name) {
  const { x, y } = await secondHeader();
  await input('swipe', x, y, x, y, 850);
  await find(label('tableAbove'), true);
  await find(label('tableAfter'), true);
  await find(label('tableLeft'), true);
  await capture('table-' + name + '-long-press');
}

async function reopenTablePicker(name) {
  await input('keyevent', '4');
  await dismissKeyboard();
  await tap('更多', true);
  await tap('Ctrl+T', true);
  await find(label('tableInsert'));
  await capture('table-' + name);
  await input('keyevent', '4');
  await dismissKeyboard();
}

async function tableBodyMenu(name) {
  const { x, y } = await secondHeader();
  const [, top, , bottom] = (await find('更多', true)).bounds;
  const bodyY = y + bottom - top;
  await input('swipe', x, bodyY, x, bodyY, 850);
  await find(label('tableDeleteRow'), true);
  await capture('table-' + name + '-body');
  await reopenTablePicker(name + '-reopened');
  await input('swipe', x, bodyY, x, bodyY, 850);
  const first = await find(label('tableAbove'), true);
  const remove = await find(label('tableDeleteRow'), true);
  const middle = (remove.bounds[0] + remove.bounds[2]) >> 1;
  await input('swipe', middle, remove.bounds[1], middle, first.bounds[3], 350);
  await find(label('tableDelete'), true);
  await capture('table-' + name + '-end');
  await reopenTablePicker(name + '-after-scroll');
}

async function checkTables(name) {
  await tap('Weekend', true);
  await input('keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_MOVE_HOME');
  await dismissKeyboard();
  await input('keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_T');
  await find(label('tableInsert'));
  await capture('table-' + name + '-shortcut');
  await input('keyevent', '4');
  await find('Weekend', true);
  await tap('更多', true);
  await tap('Ctrl+T', true);
  await find(label('tableRows'), true);
  await capture('table-' + name + '-picker');
  await tap('4 × 3');
  await dismissKeyboard();
  await find('col3', true);
  await capture('table-' + name + '-inserted');
  await tableMenu(name);
  await tap(label('tableAfter'), true);
  await dismissKeyboard();
  await find('col3', true);
  await capture('table-' + name + '-column');
  await tableBodyMenu(name);
  await tap('撤销', true);
  await tap('撤销', true);
  await dismissKeyboard();
  await find('Weekend', true);
  assert.ok(!(await screen()).some(item => item.text?.includes('col3')));
}

async function resumeEditor() {
  await applyFormats();
  await checkTables('light-1.0');
  await testMarkdownFiles(true);
  // Returning from Downloads restores the note without summoning the soft keyboard.
  await tap('Weekend', true);
  await checkShortcuts();
  await tap(zh['client.discovery.title']);
  await tap(label('title'));
  await find(source, true);
  await capture('light-1.0-after-tab');
  await launch('dark', '1.3');
  await find(source, true);
  await find('Weekend', true);
  await capture('dark-1.3-restored-source');
  await shortcuts();
  await find('Ctrl+Shift+M', true);
  await capture('dark-1.3-shortcut-restored');
  await input('keyevent', '4');
  await find(source, true);
  await tap('切换编辑模式', true);
  await find('即时渲染', true);
  await capture('dark-1.3-mode-menu');
  await tap('即时渲染', true);
  await dismissKeyboard();
  await find('Weekend', true);
  await capture('dark-1.3-instant');
  await checkTables('dark-1.3');
}

async function chooseNoteAction(action) {
  const [l, t, r, b] = (await find(title)).bounds;
  const x = (l + r) >> 1, y = (t + b) >> 1;
  await input('swipe', x, y, x, y, 850);
  const download = await find(label('export'));
  const [left, top, right, bottom] = download.bounds;
  // The header has the same import label. Select the menu item directly above Export.
  const upload = (await screen()).find(row => [row.label, row.text].includes(label('import'))
    && row.bounds[0] >= left && row.bounds[2] <= right && row.bounds[3] <= top + 1
    && top - row.bounds[3] < bottom - top);
  assert.ok(upload, 'Missing import action in the note menu.');
  await capture('dark-1.3-file-menu');
  const [x1, y1, x2, y2] = (action === 'export' ? download : upload).bounds;
  await input('tap', (x1 + x2) >> 1, (y1 + y2) >> 1);
}

async function chooseExport(name) {
  const picker = 'com.android.documentsui';
  for (let i = 0; i < 20 && !await hasFocus(picker); i++) await delay(200);
  await delay(500);
  // Only select the exact file just created by this test. Never log other picker entries.
  const item = (await screen(picker)).find(row => row.text === name || row.label === name);
  assert.ok(item, 'The exported test file is not in the system picker.');
  const [l, t, r, b] = item.bounds;
  await foreground(picker);
  await adb('shell', 'input', 'tap', (l + r) >> 1, (t + b) >> 1);
  await delay(1100);
  await find('Weekend', true);
  await capture('dark-1.3-imported');
}

async function removeTestDownload(uri) {
  assert.match(uri, /^content:\/\/media\/external\/downloads\/\d+$/);
  // MediaStore requires a package identity. On a rooted test device drop to the regular ADB shell UID.
  if (await adb('shell', 'id', '-u') === '0') {
    assert.equal(await adb('shell', 'su', '2000', '-c', "'id -u'"), '2000');
    await adb('shell', 'su', '2000', '-c', "'content delete --uri " + uri + "'");
  } else await adb('shell', 'content', 'delete', '--uri', uri);
}

async function checkManagedCopy(name, screenshot) {
  await find(zh['client.downloads.downloads']);
  await find(name, true);
  await find(zh['client.chat.completed']);
  await find(label('title'));
  await capture('managed-note-' + screenshot);
}

async function deleteManagedCopy() {
  const remove = zh['client.projectBrowser.deleted'];
  await tap(remove);
  await find(zh['client.downloads.deleteSelectedTitle'].replace('{count}', '1'));
  await tap(remove);
  await find(zh['client.mobile.noDownloadsYet']);
}

async function openDownloadHistory() {
  const downloads = zh['client.downloads.downloads'];
  const [, width, height] = [...(await adb('shell', 'wm', 'size')).matchAll(/(\d+)x(\d+)/g)].at(-1);
  for (let i = 0; i < 3; i++) {
    const visible = (await screen()).some(row => row.text === downloads && row.bounds[3] - row.bounds[1] > 30);
    if (visible) break;
    await input('swipe', width >> 1, Math.round(height * .74), width >> 1, Math.round(height * .38), 400);
  }
  await tap(downloads);
}

async function reimportAndCheckHistory(name, theme) {
  await find(zh['client.mobile.back']);
  await tap(zh['client.portForwarding.open']);
  const preview = zh['client.filePreview.openInBuiltInBrowser'];
  await find(preview);
  await capture('managed-note-' + theme + '-open');
  await tap(preview);
  await find('Weekend', true);
  await capture('managed-note-' + theme + '-preview');
  await tap(zh['client.discovery.title']);
  await openDownloadHistory();
  await find(name);
  // Re-entering from Discovery after a preview must forget the previous Notes return target.
  await tap(zh['client.discovery.back']);
  await tap(label('title'));
  await find(label('search'));
  await chooseNoteAction('import');
  await chooseExport(name);
  await tap(label('back'));
  await find(label('search'));
  assert.equal((await screen()).filter(row => row.label === title).length, 2);
  await capture(theme + '-copies');
  await launch('dark', '1.3');
  await tap(zh['client.discovery.back']);
  await openDownloadHistory();
  await checkManagedCopy(name, theme + '-restored');
  await deleteManagedCopy();
  await tap(zh['client.discovery.back']);
  await tap(label('title'));
  await find(label('search'));
  assert.equal((await screen()).filter(row => row.label === title).length, 2);
}

async function testMarkdownFiles(editor = false) {
  assert.match(title, /^[\p{L}\p{N}]+$/u);
  const theme = editor ? 'light-1.0' : 'dark-1.3';
  const name = title + '.md';
  const downloads = 'content://media/external/downloads';
  const query = () => adb('shell', 'content', 'query', '--uri', downloads, '--projection',
    '_id:owner_package_name', '--where', '"_display_name=\'' + name + '\'"');
  assert.equal(await query(), 'No result found.');
  const testUri = record => {
    const id = record.match(/_id=(\d+),/)?.[1];
    if (id && !record.includes('\n') && record.endsWith('owner_package_name=' + app)) return downloads + '/' + id;
  };
  try {
    if (editor) await tap(label('export'));
    else await chooseNoteAction('export');
    await find(zh['client.downloads.addedToDownloads']);
    await capture('managed-note-' + theme + '-notice');
    await tap(zh['client.mobile.view.db8db0']);
    await checkManagedCopy(name, theme + '-downloads');
    const uri = testUri(await query());
    assert.ok(uri, 'No download owned by the isolated test app.');
    const text = await adb('shell', 'content', 'read', '--uri', uri);
    assert.ok(text.includes(source) && text.includes('Weekend'));
    if (editor) {
      await deleteManagedCopy();
      await input('keyevent', '4');
      await find('Weekend', true);
    } else await reimportAndCheckHistory(name, theme);
    assert.equal(await query(), 'No result found.');
    await capture('managed-note-' + theme + '-back');
  } finally {
    const uri = testUri(await query());
    if (uri) await removeTestDownload(uri);
    assert.equal(await query(), 'No result found.');
  }
}

async function exercise() {
  await launch('light', '1.0');
  await capture('light-1.0-remote');
  await tap(title);
  await find(marker, true);
  await capture('light-1.0-editor');
  await state('offline');
  await tap(label('refresh'));
  await find(label('offline'));
  const [l, t, r, b] = (await find(marker, true)).bounds;
  await input('tap', (l + r) >> 1, Math.min(t + 42, (t + b) >> 1));
  await input('keyevent', 'KEYCODE_MOVE_END');
  await input('text', 'Weekend');
  await find('Weekend', true);
  await dismissKeyboard();
  await capture('light-1.0-offline');
  await resumeEditor();
  await input('keyevent', '4');
  await find(label('search'));
  await capture('dark-1.3-back-to-list');
  await input('keyevent', '4');
  await find(zh['client.discovery.ssh']);
  await launch('dark', '1.3');
  await find(label('offline'));
  await capture('dark-1.3-list');
  await tap(title);
  await find('Weekend', true);
  await capture('dark-1.3-restored');
  await tap(label('back'));
  await testMarkdownFiles();
  await state('seed');
  await tap(label('refresh'));
  await find('阅读记录 1');
  await capture('dark-1.3-overflow');
  await scroll('dark-1.3');
  await launch('light', '1.0');
  await scroll('light-1.0');
  await tap(zh['client.discovery.back']);
  await find(zh['client.discovery.ssh']);
}

async function scroll(name) {
  const [, width, height] = [...(await adb('shell', 'wm', 'size')).matchAll(/(\d+)x(\d+)/g)].at(-1);
  for (let i = 0; i < 6; i++) {
    await input('swipe', width >> 1, Math.round(height * .70), width >> 1, Math.round(height * .25), 200);
  }
  await find('阅读记录 28');
  await capture(name + '-end');
}

await mkdir(output, { recursive: true });
assert.ok((await adb('shell', 'pm', 'path', app)).includes('package:'));
assert.notEqual(await adb('shell', 'getprop', 'ro.kernel.qemu'), '1');
assert.ok(!(await adb('reverse', '--list')).includes(fixture));
await prepareHierarchy({ adb, output });
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
await adb('reverse', fixture, 'tcp:' + port);
try {
  await adb('shell', 'pm', 'grant', app, 'android.permission.POST_NOTIFICATIONS');
  await exercise();
} catch (error) {
  await capture('failure').catch(() => {});
  throw error;
} finally {
  await adb('shell', 'am', 'force-stop', app).catch(() => {});
  const reset = originalScale === 'null' ? ['delete', 'system', 'font_scale'] : ['put', 'system', 'font_scale', originalScale];
  await adb('shell', 'settings', ...reset);
  await adb('reverse', '--remove', fixture);
  assert.equal(await adb('shell', 'settings', 'get', 'system', 'font_scale'), originalScale);
}
