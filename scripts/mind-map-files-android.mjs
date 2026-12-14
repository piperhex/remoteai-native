import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';

const path = '/api/v1/mind-maps';
const files = new Map();

export function seedMap(name, document) {
  const id = randomUUID();
  files.set(id, { revision: 1, modified: Date.now(), name, document, conflict: false, replicas: {} });
  return () => files.get(id).document;
}

export async function serveMaps(request, route) {
  if (route === path) {
    const list = Array.from(files, ([id, { name, modified, revision }]) => ({ id, name, modified, revision }));
    return { files: list };
  }
  if (!route.startsWith(path + '/')) return;
  const id = route.slice(path.length + 1);
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const input = JSON.parse(Buffer.concat(chunks).toString());
  const file = files.get(id) || { revision: 0, replicas: {}, document: null, conflict: false };
  if (!input.document) return file;
  if (file.revision !== input.revision) return { ...file, conflict: true };
  const result = { ...file, document: input.document, name: input.name,
    revision: file.revision + 1, modified: Date.now() };
  files.set(id, result);
  return result;
}

function seedMore() {
  for (let i = 1; i <= 18; i++) {
    const name = 'Release ' + String(i).padStart(2, '0');
    files.set(randomUUID(), { revision: 1, modified: i, name, document: { id: 'root', topic: name },
      conflict: false, replicas: {} });
  }
}

async function scrollList(controls, name) {
  const { adb, screen, foreground, capture, tap, find, label } = controls;
  const size = await adb('shell', 'wm', 'size');
  const [width, height] = size.match(/(\d+)x(\d+)/g).at(-1).split('x').map(Number);
  const x = String(Math.round(width / 2));
  const from = String(Math.round(height * .78)), to = String(Math.round(height * .28));
  for (let step = 0; step < 10; step++) {
    await foreground();
    await adb('shell', 'input', 'swipe', x, from, x, to, '430');
    await delay(540);
    const target = (await screen()).find(row => row.text === 'Release 01');
    if (step >= 4 && target && target.bounds[1] > height * .53 && target.bounds[3] < height * .94) {
      await capture(name + '-end');
      await tap('Release 01');
      await find(label('newSheet'));
      await find('Release 01');
      await capture(name + '-last-open');
      return;
    }
  }
  throw new Error('The last map was not reachable');
}

async function addSibling(controls, name) {
  const { tap, label, find, capture, foreground, adb, screen } = controls;
  const first = label('branchName').replace('{n}', '1');
  await tap(first);
  await capture(name + '-selected');
  const entries = await screen();
  const handles = entries.filter(entry => entry.text === label('addSibling') && entry.enabled)
    .sort((a, b) => a.bounds[1] - b.bounds[1]);
  assert.ok(handles.length, 'Expected the quick add sibling button');
  const [l, t, r, b] = handles[0].bounds;
  const topic = await find(first);
  assert.ok(t >= topic.bounds[3] - 8 && t - topic.bounds[3] < 100, 'Sibling handle should be below the topic');
  await foreground();
  await adb('shell', 'input', 'tap', String((l + r) >> 1), String((t + b) >> 1));
  await delay(600);
  await foreground();
  await adb('shell', 'input', 'text', 'RemoteAI');
  await adb('shell', 'input', 'keyevent', 'KEYCODE_ENTER');
  await find('RemoteAI');
  await find(label('synced'));
  await capture(name + '-added');
}

async function create(controls, name) {
  const { tap, label, find, capture } = controls;
  await tap(label('newFrom'));
  await find(label('createFile'));
  await capture(name + '-create');
  await tap(label('createFile'));
  await find(label('newSheet'));
}

export async function checkFiles(controls, name, dark) {
  const { launch, tap, find, label, capture, foreground, adb } = controls;
  const title = label('defaultFile');
  const second = label('sheetNumber').replace('{name}', title).replace('{n}', '2');
  await launch();
  if (!dark) {
    await capture(name + '-empty');
    await create(controls, name);
    await tap(label('logic'));
  } else await tap(title);
  await addSibling(controls, name);
  await tap(label('backToFiles'));
  await find(title);
  if (!dark) {
    await create(controls, name + '-second');
    await tap(label('down'));
    await find(label('branchName').replace('{n}', '1'));
    await find(label('synced'));
    await foreground();
    await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  }
  await find(second);
  await delay(450);
  await capture(name + '-files');
  await tap(title, true);
  await find(label('deleteFile'));
  await capture(name + '-menu');
  await foreground();
  await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await find(second);
  await tap(second);
  await find(label('newSheet'));
  await launch();
  await find(second);
  await find(title);
  await capture(name + '-restarted');
  await tap(title);
  await find('RemoteAI');
  await capture(name + '-restored');
  const first = [...files.values()].find(file => file.name === title);
  const root = first.document.children[0];
  assert.equal(root.children[1].topic, 'RemoteAI');
  assert.equal(root.children.length, dark ? 6 : 5);
  await foreground();
  await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  await find(label('library'));
  if (!dark) seedMore();
  await tap(label('refreshFiles'));
  await find('Release 18');
  await scrollList(controls, name);
}
