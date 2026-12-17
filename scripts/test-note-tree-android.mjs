import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { replicaDriver } from './replica-android.mjs';

const { ANDROID_SERIAL: serial, NOTES_OUTPUT: output, NOTES_PORT: port, NOTES_TITLE: title,
  NOTES_CHILD: child, NOTES_DOCUMENT: note, NOTES_SIBLING: other } = process.env;
assert.ok(serial && output && title && child && note && other && /^\d+$/.test(port));
const { app, label, adb, foreground, screen, find, input, tap, capture, state, launch,
  verify } = replicaDriver('notes', { serial, output, port, title: other });

const center = ([l, t, r, b]) => [(l + r) >> 1, (t + b) >> 1];
const grip = name => label('moveItem').replace('{title}', name);
const shown = async name => (await screen()).some(item => item.text === name || item.label === name);
const menuItems = [label('create'), label('createFolder'), zh['client.projectExplorer.rename'],
  label('import'), label('exportFolder'), zh['client.projectExplorer.delete']];

async function menu(name, kind = 'long-press') {
  const [x, y] = center((await find(name)).bounds);
  if (kind === 'right-click') {
    await foreground();
    const reply = await adb('shell', 'uiautomator', 'runtest', '/system/framework/android.test.base.jar',
      '/data/local/tmp/chat-hierarchy.jar', '-e', 'x', String(x), '-e', 'y', String(y),
      '-c', 'dev.codexswitch.testing.NoteGestureTest');
    assert.match(reply, /OK \(1 test\)/);
  } else await input('swipe', x, y, x, y, 800);
  await find(label('exportFolder'));
  const rows = await screen();
  for (const action of menuItems) assert.ok(rows.some(row => row.label === action || row.text === action), action);
}

async function synced(predicate) {
  for (let i = 0; i < 40; i++) {
    const { tree } = await state('tree');
    if (predicate(tree)) return;
    await delay(200);
  }
  assert.fail('Unexpected directory ' + JSON.stringify((await state('tree')).tree));
}

async function drag(name, to, screenshot) {
  const from = center((await find(grip(name))).bounds);
  const end = center((await find(to || label('root'))).bounds);
  const dragging = input('swipe', ...from, ...end, screenshot ? 1450 : 670);
  if (screenshot) {
    await delay(1330);
    await capture('tree-' + screenshot);
  }
  await dragging;
  await synced(({ folders, placements }) => {
    const parent = to ? folders.find(row => row.title === to).id : '';
    if (name === note) return (placements[0]?.parentId ?? '') === parent;
    return folders.find(row => row.title === name)?.parentId === parent;
  });
}

async function createAndRename() {
  await tap(label('createFolder'));
  await find(label('folderName'));
  await input('text', 'Work');
  await tap(zh['client.projectBrowser.save']);
  await find('Work');
  await menu('Work');
  await tap(zh['client.projectExplorer.rename']);
  await find(zh['client.projectBrowser.save']);
  await find('Work');
  await input('text', 'Journal');
  await find('Journal');
  await capture('tree-light-1.0-rename');
  await tap(zh['client.projectBrowser.save']);
  await find('Journal');
  assert.equal(await shown('Work'), false);
  await menu('Journal');
  await tap(zh['client.projectExplorer.delete']);
  await tap(label('deleteFolder'));
  assert.equal(await shown('Journal'), false);
}

async function checkGestures() {
  await menu(title, 'right-click');
  await capture('tree-light-1.0-right-click');
  await input('keyevent', '4');
  await menu(title);
  await capture('tree-light-1.0-long-press');
  await input('keyevent', '4');
  await tap(label('expandAll'));
  await find(child);
  await tap(grip(note));
  await find(label('moveTo'));
  await capture('tree-light-1.0-move');
  await tap(label('cancel'));
  await drag(note, child, 'light-1.0-drag');
  await drag(child, '', 'light-1.0-root');
  await drag(child, title);
  await drag(note, '');
  await drag(note, child);
  await capture('tree-light-1.0-expanded');
  await state('readback');
}

async function exportZip() {
  assert.match(title, /^[\p{L}\p{N}]+$/u);
  const name = title + '.zip';
  const base = 'content://media/external/downloads';
  const query = () => adb('shell', 'content', 'query', '--uri', base, '--projection',
    '_id:owner_package_name', '--where', '"_display_name=\'' + name + '\'"');
  assert.equal(await query(), 'No result found.');
  await menu(title);
  await tap(label('exportFolder'));
  await find(zh['client.downloads.addedToDownloads'], false, 20);
  await capture('tree-light-1.0-exported');
  await tap(zh['client.mobile.view.db8db0']);
  await find(name, true);
  await find(zh['client.chat.completed']);
  await capture('tree-light-1.0-downloads');
  const record = await query();
  const id = record.match(/_id=(\d+),/)?.[1];
  assert.ok(id && !record.includes('\n') && record.endsWith('owner_package_name=' + app));
  const args = ['-s', serial, 'exec-out', 'content', 'read', '--uri', base + '/' + id];
  const file = await promisify(execFile)('adb', args, { encoding: 'buffer', windowsHide: true });
  await writeFile(join(output, 'android-tree.zip'), file.stdout);
  const remove = zh['client.projectBrowser.deleted'];
  await tap(remove);
  await find(zh['client.downloads.deleteSelectedTitle'].replace('{count}', '1'));
  await tap(remove);
  await find(zh['client.mobile.noDownloadsYet']);
  assert.equal(await query(), 'No result found.');
  await input('keyevent', '4');
  await find(title);
}

async function restore() {
  await tap(label('collapseAll'));
  assert.equal(await shown(child), false);
  await capture('tree-light-1.0-collapsed');
  await tap(title);
  await find(child);
  assert.equal(await shown(note), false);
  await launch('dark', '1.3');
  await find(child);
  assert.equal(await shown(note), false);
  await capture('tree-dark-1.3-restored');
  await tap(label('expandAll'));
  await find(note);
  await capture('tree-dark-1.3-expanded');
  await menu(child);
  await capture('tree-dark-1.3-long-press');
  await input('keyevent', '4');
  await menu(title, 'right-click');
  await capture('tree-dark-1.3-right-click');
  await tap(zh['client.projectExplorer.delete']);
  await find(label('deleteSyncedContents'));
  await capture('tree-dark-1.3-delete');
  await tap(label('cancel'));
  await find(note);
  await menu(title);
  await tap(zh['client.projectExplorer.delete']);
  await tap(label('deleteFolder'));
  await synced(tree => tree.folders.length === 1);
  assert.equal(await shown(note), false);
  await capture('tree-dark-1.3-deleted');
  await tap(label('collapseAll'));
}

async function checkScroll(theme) {
  await find('阅读记录 1');
  await capture('tree-' + theme + '-overflow');
  await tap(grip('阅读记录 1'));
  await find(label('moveTo'));
  const list = (await screen()).find(item => item.type.endsWith('ScrollView') && item.label === label('moveTo'));
  assert.ok(list, 'Missing destination list');
  const [left, top, right, bottom] = list.bounds;
  const x = (left + right) >> 1;
  for (let i = 0; i < 6; i++) await input('swipe', x, bottom - 70, x, top + 50, 200);
  await find('阅读计划 24');
  await capture('tree-' + theme + '-destinations');
  await tap(label('cancel'));
  const [, w, h] = [...(await adb('shell', 'wm', 'size')).matchAll(/(\d+)x(\d+)/g)].at(-1);
  for (let i = 0; i < 7; i++) {
    await input('swipe', w >> 1, Math.round(h * .70), w >> 1, Math.round(h * .25), 200);
  }
  await find('阅读记录 28');
  await capture('tree-' + theme + '-end');
}

await verify(async () => {
  await launch('light', '1.0');
  await find(note);
  assert.equal(await shown(child), false);
  await createAndRename();
  await checkGestures();
  await exportZip();
  await restore();
  await state('seed&folders');
  await tap(label('refresh'));
  await checkScroll('dark-1.3');
  for (const [theme, scale] of [['light', '1.0'], ['light', '1.3'], ['dark', '1.0']]) {
    await launch(theme, scale);
    await checkScroll(theme + '-' + scale);
  }
  await tap(zh['client.discovery.back']);
  await find(zh['client.discovery.ssh']);
});
