import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { replicaDriver } from './replica-android.mjs';
import { serveLibraries, top, child, other } from './library-android-server.mjs';

const { ANDROID_SERIAL: serial, LIBRARY_SCREENSHOTS: output, LIBRARY_KIND: only } = process.env;
assert.ok(serial && output, 'Use an isolated -PlibraryTest installation and a physical Android device');
const sections = ['boards', 'workbooks', 'mindMap', 'notes'].filter(kind => !only || only === kind);
assert.ok(sections.length);
const server = await serveLibraries();
const { adb, capture, find, foreground, input, launch, screen, tap, verify } =
  replicaDriver('library', { serial, output, port: server.port, title: top });
const label = (kind, key) => zh['client.' + kind + '.' + key];
const notes = key => label('notes', key);
const grip = title => notes('moveItem').replace('{title}', title);
const center = ([l, t, r, b]) => [(l + r) >> 1, (t + b) >> 1];
const fileName = kind => kind === 'mindMap' ? label(kind, 'defaultFile')
  : label(kind, 'untitled').replace('{number}', '1');
const create = kind => label(kind, kind === 'mindMap' ? 'newFrom' : 'create');
const back = () => input('keyevent', '4');

async function menu(title, click = false) {
  const [x, y] = center((await find(title)).bounds);
  if (click) {
    await foreground();
    const result = await adb('shell', 'uiautomator', 'runtest', '/system/framework/android.test.base.jar',
      '/data/local/tmp/chat-hierarchy.jar', '-e', 'fixture', 'library', '-e', 'x', String(x), '-e', 'y', String(y),
      '-c', 'dev.codexswitch.testing.NoteGestureTest');
    assert.match(result, /OK \(1 test\)/);
  } else await input('swipe', x, y, x, y, 800);
  await find(zh['client.projectExplorer.rename']);
  const rows = await screen();
  // The header behind the overlay also exposes creation actions. Only compare actual menu items.
  const popup = rows.find(row => row.type.endsWith('ScrollView') && row.label === title);
  assert.ok(popup);
  const [left, top, right, bottom] = popup.bounds;
  return rows.filter(({ label, bounds: [l, t, r, b] }) =>
    label && label !== title && l >= left && t >= top && r <= right && b <= bottom);
}

async function compareMenus(title, prefix) {
  const actions = (await menu(title, true)).map(row => row.label);
  assert.ok(actions.includes(zh['client.projectExplorer.rename']));
  await capture(prefix + '-mouse');
  await back();
  const touch = await menu(title);
  assert.deepEqual(touch.map(row => row.label), actions);
  await capture(prefix + '-touch');
  return touch;
}

async function placed(kind, title, parent) {
  for (let i = 0; i < 50; i++) {
    const { folders, placements } = server.libraries[kind].tree;
    const id = parent ? folders.find(row => row.title === parent)?.id : '';
    const actual = title === fileName(kind) ? placements[0]?.parentId ?? ''
      : folders.find(row => row.title === title)?.parentId;
    if (id !== undefined && actual === id) return;
    await delay(200);
  }
  assert.fail('Unexpected ' + kind + ' directory ' + JSON.stringify(server.libraries[kind].tree));
}

async function drag(kind, title, to, snapshot) {
  const from = center((await find(grip(title))).bounds);
  const end = center((await find(to || notes('root'))).bounds);
  const move = input('swipe', ...from, ...end, snapshot ? 1800 : 700);
  if (snapshot) {
    await delay(1650);
    await capture(snapshot);
  }
  await move;
  await placed(kind, title, to);
}

async function editor(kind, prefix) {
  if (kind === 'boards') await find('矩形', true, 25);
  else await find(label(kind, kind === 'mindMap' ? 'newSheet' : 'back'), true, 25);
  await delay(1400);
  const navigation = label(kind, kind === 'mindMap' ? 'backToFiles' : 'back');
  await find(navigation, true);
  await capture(prefix + '-editor');
  if (prefix.endsWith('1.3')) await tap(navigation, true);
  else await back();
  await find(grip(fileName(kind)));
}

async function exercise(kind, prefix) {
  await tap(notes('expandAll'));
  await find(child);
  const choices = await compareMenus(child, prefix + '-folder');
  const item = choices.find(row => row.label === create(kind));
  assert.ok(item);
  await input('tap', ...center(item.bounds));
  if (kind === 'mindMap') await tap(label(kind, 'createFile'));
  await editor(kind, prefix);
  const name = fileName(kind);
  await placed(kind, name, child);
  await capture(prefix + '-tree');
  await compareMenus(name, prefix + '-file');
  await back();
  await tap(grip(name));
  await find(notes('moveTo'));
  await capture(prefix + '-move');
  await tap(notes('cancel'));
  await drag(kind, name, '');
  await drag(kind, name, child, prefix + '-drag');
  await drag(kind, child, other);
  await drag(kind, child, top);
  await menu(top);
  await tap(zh['client.projectExplorer.delete']);
  await find(notes('deleteFolder'));
  await capture(prefix + '-confirm');
  await tap(notes('cancel'));
  await find(grip(name));
}

async function scroll(kind, prefix) {
  const [, width, height] = [...(await adb('shell', 'wm', 'size')).matchAll(/(\d+)x(\d+)/g)].at(-1);
  await find('资料 01');
  await capture(prefix + '-overflow');
  for (let i = 0; i < 7; i++) {
    await input('swipe', width >> 1, Math.round(height * .70), width >> 1, Math.round(height * .28), 240);
  }
  await find('资料 28');
  await capture(prefix + '-end');
  assert.equal(server.libraries[kind].tree.placements.length, 1);
}

async function visit(kind, prefix, first, overflow) {
  if (!first) {
    await tap(label(kind, 'title'));
    await find(top);
  }
  if (overflow) await scroll(kind, prefix);
  else if (prefix.endsWith('light-1.0')) await exercise(kind, prefix);
  else {
    await find(grip(fileName(kind)));
    await capture(prefix + '-tree');
    await tap(fileName(kind));
    await editor(kind, prefix);
  }
  await back();
  await find(zh['client.discovery.ssh']);
}

try {
  await verify(async () => {
    for (const overflow of [false, true]) {
      if (overflow) for (const kind of sections) server.libraries[kind].populate();
      for (const [theme, scale] of [['light', '1.0'], ['dark', '1.3'], ['light', '1.3'], ['dark', '1.0']]) {
        await launch(theme, scale, sections[0]);
        for (const kind of sections) {
          await visit(kind, [kind, theme, scale].join('-'), kind === sections[0], overflow);
        }
      }
    }
  });
} finally { server.close(); }
