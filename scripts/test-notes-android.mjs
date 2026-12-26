import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { replicaDriver } from './replica-android.mjs';
import { noteTableChecks } from './notes-android-tables.mjs';

// The parent's notes-android Playwright suite supplies a real browser peer and an isolated account.
const { ANDROID_SERIAL: serial, NOTES_OUTPUT: output, NOTES_PORT: port,
  NOTES_TITLE: title, NOTES_MARKER: marker } = process.env;
assert.ok(serial && output && title && (marker || process.env.NOTES_READING) && /^\d+$/.test(port));
const driver = replicaDriver('notes', { serial, output, port, title });
const { app, label, adb, hasFocus, foreground, screen, find, input, tap, capture, state, launch,
  dismissKeyboard, verify } = driver;

async function applyFormats() {
  // Work backwards so a formatted word never changes the offset of the next selection.
  const formats = [['雨伞', '删除线'], ['相机', '斜体'], ['南门', '粗体'], ['九点', label('highlight')]];
  for (const [word, button] of formats) {
    const index = marker.indexOf(word);
    assert.ok(index > 0);
    await input('keyevent', 'KEYCODE_MOVE_HOME', ...Array(index).fill('KEYCODE_DPAD_RIGHT'));
    for (let i = 0; i < word.length; i++) await input('keycombination', 'KEYCODE_SHIFT_LEFT', 'KEYCODE_DPAD_RIGHT');
    if (button === '删除线' || button === '斜体') await tap(label('tableMore'), true);
    await tap(button, true);
  }
  await input('keyevent', 'KEYCODE_MOVE_HOME');
  await dismissKeyboard();
  await capture('light-1.0-inline');
}

const source = '==九点==从**南门**出发，带上*相机*和~~雨伞~~';
const toggleView = () => input('keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_SLASH');
const customView = () => input('keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_SHIFT_LEFT', 'KEYCODE_M');

async function shortcuts() {
  await tap('切换编辑模式', true);
  await tap(label('shortcuts'));
  await find(label('shortcutReset'));
  await dismissKeyboard();
}

async function splitState() {
  const { bounds: [left, top, right, bottom] } = await find(source, true);
  const nodes = await screen();
  const view = nodes.findLast(node => node.type.endsWith('WebView') && node.bounds[3] > bottom);
  assert.ok(view, 'The source and preview should share the editor WebView.');
  const label = zh['client.projectBrowser.resizeEditorPanes'];
  const divider = nodes.find(node => [node.text, node.label].some(text => text?.includes(label)));
  // Some Android WebViews omit ARIA separators from the accessibility hierarchy.
  const dpi = Number((await adb('shell', 'wm', 'density')).match(/\d+/g).at(-1));
  const gutter = divider ? divider.bounds[3] - divider.bounds[1] : Math.round(24 * dpi / 160);
  const footer = nodes.find(row => [row.label, row.text].includes(zh['client.notes.outline']));
  assert.ok(footer && footer.bounds[1] > bottom, 'The reading controls should sit below the preview.');
  // The WebView and its accessibility children round CSS pixels independently.
  assert.ok(Math.abs(footer.bounds[3] - view.bounds[3]) <= Math.ceil(dpi / 160));
  const size = footer.bounds[1] - top - gutter;
  const ratio = (bottom - top) / size;
  return { x: (left + right) >> 1, y: bottom + (gutter >> 1), size, ratio };
}

async function resizeSplit(from, to, name) {
  const { x, y, size, ratio } = await splitState();
  assert.ok(Math.abs(ratio - from) < .03, 'Unexpected initial source share ' + ratio);
  await input('swipe', x, y, x, y + Math.round((to - ratio) * size), 550);
  const moved = await splitState();
  assert.ok(Math.abs(moved.ratio - to) < .03, 'Unexpected resized source share ' + moved.ratio);
  await capture('split-' + name);
}

async function checkShortcuts() {
  await toggleView();
  await dismissKeyboard();
  await find(source, true);
  await capture('light-1.0-source');
  await resizeSplit(.5, .34, 'light-preview');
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

const checkTables = noteTableChecks({ capture, dismissKeyboard, find, input, label, screen, tap });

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
  await resizeSplit(.34, .66, 'dark-source');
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

// At larger font scales the last entries in Discover can be outside the accessibility viewport.
async function revealDiscoveryEntry(name) {
  const [, width, height] = [...(await adb('shell', 'wm', 'size')).matchAll(/(\d+)x(\d+)/g)].at(-1);
  for (let i = 0; i < 3; i++) {
    const visible = (await screen()).some(row => row.text === name && row.bounds[3] - row.bounds[1] > 30);
    if (visible) break;
    await input('swipe', width >> 1, Math.round(height * .74), width >> 1, Math.round(height * .38), 400);
  }
  const row = await find(name);
  assert.ok(row.bounds[3] > row.bounds[1]);
}

async function openDownloadHistory() {
  const downloads = zh['client.downloads.downloads'];
  await revealDiscoveryEntry(downloads);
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

async function toggleTypewriter() {
  await tap(label('writingModes'), true);
  await tap(label('typewriterMode'), true);
  await input('keyevent', 'KEYCODE_BACK');
  await find(label('outline'), true);
}

async function checkKeyboardUndo() {
  const ctrl = key => input('keycombination', 'KEYCODE_CTRL_LEFT', key);
  await tap('Weekend', true);
  await ctrl('KEYCODE_F');
  await find(zh['client.projectBrowser.matchCase'], true);
  await input('text', 'Weekend');
  await find('1 / 1', true);
  await dismissKeyboard();
  await input('keyevent', 'KEYCODE_ESCAPE');
  await find(label('outline'), true);
  await capture('keyboard-selection');
  await input('text', 'X');
  await find(marker + 'X', true);
  await capture('keyboard-edited');
  await ctrl('KEYCODE_Z');
  await find(marker + 'Weekend', true);
  await capture('keyboard-undo');
  await ctrl('KEYCODE_Y');
  await find(marker + 'X', true);
  await capture('keyboard-redo');
  await ctrl('KEYCODE_Z');
  await find(marker + 'Weekend', true);
  await input('keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_SHIFT_LEFT', 'KEYCODE_Z');
  await find(marker + 'X', true);
  await ctrl('KEYCODE_Z');
  await find(marker + 'Weekend', true);
  // Editing again must replace the restored range, even with the software keyboard visible.
  await input('text', 'Y');
  await find(marker + 'Y', true);
  await capture('keyboard-replace');
  await ctrl('KEYCODE_Z');
  await find(marker + 'Weekend', true);
  await dismissKeyboard();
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
  await toggleTypewriter();
  const [l, t, r, b] = (await find(marker, true)).bounds;
  await input('tap', (l + r) >> 1, Math.min(t + 42, (t + b) >> 1));
  await input('keyevent', 'KEYCODE_MOVE_END');
  await input('text', 'Weekend');
  await find('Weekend', true);
  await capture('light-1.0-typewriter');
  await dismissKeyboard();
  await capture('light-1.0-typewriter-expanded');
  await toggleTypewriter();
  await capture('light-1.0-offline');
  await checkKeyboardUndo();
  await resumeEditor();
  await input('keyevent', '4');
  await find(label('search'));
  await capture('dark-1.3-back-to-list');
  await input('keyevent', '4');
  await revealDiscoveryEntry(zh['client.discovery.ssh']);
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
  await revealDiscoveryEntry(zh['client.discovery.ssh']);
}

async function scroll(name) {
  const [, width, height] = [...(await adb('shell', 'wm', 'size')).matchAll(/(\d+)x(\d+)/g)].at(-1);
  for (let i = 0; i < 6; i++) {
    await input('swipe', width >> 1, Math.round(height * .70), width >> 1, Math.round(height * .25), 200);
  }
  await find('阅读记录 28');
  await capture(name + '-end');
}

if (process.env.NOTES_READING) {
  const { checkNoteReading } = await import('./notes-android-reading.mjs');
  await verify(() => checkNoteReading(driver, title, process.env.NOTES_READING));
} else await verify(exercise);
