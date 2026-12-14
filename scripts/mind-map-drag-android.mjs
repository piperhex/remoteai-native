import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { seedMap } from './mind-map-files-android.mjs';

const mainFill = 0x101114;
const insertionBlue = 0x2aa6fa;

function productPlan() {
  const groups = [
    ['确认目标', '用户访谈', '验收标准'], ['拆解方案', '交互原型', '研发排期'],
    ['联调测试', '桌面与移动端', '异常与恢复'], ['上线复盘', '发布说明', '收集反馈'],
  ];
  const children = groups.map(([topic, ...tasks], i) => ({ id: 'branch' + i, topic,
    children: tasks.map((topic, j) => ({ id: 'task' + i + j, topic })) }));
  const root = { id: 'launch', topic: '新产品发布', children };
  const options = { id: root.id, layout: 'right', name: root.topic };
  return { id: 'remoteai_workbook_v2', topic: 'RemoteAI/MindMap/2',
    children: [root, { id: 'remoteai_index_0', topic: JSON.stringify([options]) }] };
}

// Android WebView may merge every topic into one accessibility node. Locate the four dark
// main topics of this fixed logic chart by their visible fill, independent of font scale.
function mainTopics({ width, height, color }) {
  const rows = [];
  for (let y = Math.round(height * .15); y < height * .78; y++) {
    let count = 0, total = 0;
    for (let x = Math.round(width * .4); x < width * .85; x++) {
      if (color(x, y) !== mainFill) continue;
      count++;
      total += x;
    }
    if (count < width * .05) continue;
    const current = rows.at(-1);
    if (!current || y > current.bottom + 2) rows.push({ top: y, bottom: y, x: total / count, count });
    else {
      current.bottom = y;
      if (count > current.count) Object.assign(current, { x: total / count, count });
    }
  }
  return rows.filter(row => row.bottom - row.top > width * .03)
    .map(row => [Math.round(row.x), Math.round((row.top + row.bottom) / 2)]);
}

async function waitForPreview(readPixels, [x, y]) {
  for (let attempt = 0; attempt < 6; attempt++) {
    await delay(150);
    const { width, color } = await readPixels();
    let blue = 0;
    for (let row = y - Math.round(width * .1); row < y + width * .08; row++) {
      for (let col = x; col < x + width * .2; col++) {
        if (color(col, row) === insertionBlue) blue++;
      }
    }
    if (blue > 20) return;
  }
  assert.fail('Expected a blue connector and insertion marker before releasing the branch');
}

async function drag(controls, from, to, preview) {
  const { adb, foreground, capture } = controls;
  const point = (action, coords) => adb('shell', 'input', 'motionevent', action, ...coords.map(String));
  await foreground();
  await point('DOWN', from);
  try {
    await point('MOVE', from.map((n, i) => Math.round((n + to[i]) / 2)));
    await point('MOVE', to);
    if (preview) {
      await waitForPreview(controls.readPixels, to);
      await capture(preview);
    }
  } finally { await point('UP', to); }
  await delay(600);
}

export async function checkBranchDrag(controls, name) {
  const { capture, label, launch, find, readPixels, tap } = controls;
  const file = 'Launch ' + Date.now().toString(36);
  const saved = seedMap(file, productPlan());
  const settings = () => JSON.parse(saved().children[1].topic)[0].marks;
  const position = () => settings().find(mark => mark.id === 'branch3');
  await launch();
  await tap(file);
  await find(label('synced'));
  const image = await readPixels();
  const { width, height } = image;
  const topics = mainTopics(image);
  assert.equal(topics.length, 4);
  const blank = [Math.round(width * .43), Math.round(height * .65)];
  await drag(controls, topics.at(-1), blank);
  await find(label('synced'));
  const before = position();
  assert.ok(Number.isFinite(before.x) && Number.isFinite(before.y));
  await capture(name + '-detached');
  const moved = [Math.round(width * .31), Math.round(height * .61)];
  await drag(controls, blank, moved);
  await find(label('synced'));
  assert.ok(position().x < before.x && position().y < before.y);
  const attached = mainTopics(await readPixels());
  assert.equal(attached.length, 3);
  const [[left, first], [, second]] = attached;
  // Approach along the connector, leaving the insertion marker visible beside the dragged topic.
  const gap = [Math.round(left - (second - first) * .55), Math.round((first + second) / 2)];
  await drag(controls, moved, gap, name + '-preview');
  await find(label('synced'));
  assert.deepEqual(saved().children[0].children.map(node => node.id), ['branch0', 'branch3', 'branch1', 'branch2']);
  assert.deepEqual(saved().children[0].children[1].children.map(node => node.topic), ['发布说明', '收集反馈']);
  assert.equal(position()?.x, undefined);
  await capture(name + '-rejoined');
  await tap(label('undo'));
  await find(label('synced'));
  assert.ok(Number.isFinite(position().x));
  await tap(label('redo'));
  await find(label('synced'));
  assert.equal(saved().children[0].children[1].topic, '上线复盘');
}
