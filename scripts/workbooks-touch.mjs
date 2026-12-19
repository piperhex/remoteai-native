import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { capture, density, find, input, label, launch, screen, tap } from './workbooks-device.mjs';

// Use the default-size, blank-sheet grid in the isolated app. The rows are 20 CSS pixels
// tall, the default columns 64. Coordinates are relative to the WebView, not the status bar.
export async function touchFormula(name) {
  await tap(name);
  await delay(2400);
  const web = (await screen()).find(row => row.type === 'android.webkit.WebView');
  assert.ok(web);
  const scale = await density();
  const x = dp => Math.round(web.bounds[0] + scale * dp);
  const y = dp => Math.round(web.bounds[1] + scale * dp);
  const select = async (dx, dy) => {
    await input('tap', x(dx), y(dy));
    await delay(600);
  };
  await select(120, 174);
  await select(260, 114);
  await input('text', "'=SUM('");
  await delay(600);
  await input('swipe', x(54), y(174), x(54), y(194), 800);
  await delay(500);
  await capture('light-1.0-touch-reference');
  await input('keyevent', 'KEYCODE_ENTER');
  await delay(750);
  await select(120, 174);
  await find('=SUM(A1:A2)');
  await input('swipe', x(153), y(183), x(153), y(211), 800);
  await delay(750);
  await select(120, 194);
  await find('=SUM(A2:A3)');
  await capture('light-1.0-touch-fill');
  await tap(label('undo'));
  await select(120, 194);
  assert.ok(!(await screen()).some(row => row.text === '=SUM(A2:A3)'));
  await tap(label('redo'));
  await select(120, 194);
  await find('=SUM(A2:A3)');
  await tap(label('back'));
  await find(label('search'));
}

function workbookRows(nodes) {
  // Android can keep offscreen rows in the accessibility tree with inverted clipped bounds.
  return nodes.filter(row => row.bounds[3] > row.bounds[1] && /^(?:Workbook|工作簿)\d+$/.test(row.label));
}

async function scrollList(mode, scale) {
  await launch(mode, scale);
  const area = (await screen()).find(item => item.type.endsWith('ScrollView') && item.label === label('title'));
  assert.ok(area, 'Missing workbook list');
  const [left, top, right, bottom] = area.bounds;
  const x = (left + right) >> 1;
  const at = ratio => Math.round(top + (bottom - top) * ratio);
  const expected = Math.ceil((bottom - top) / (await density() * 82)) + 2;
  // A fresh installation has only one workbook. Make real files through the header until it overflows.
  if (mode === 'light') {
    const count = workbookRows(await screen()).length;
    for (let i = count; i < expected; i++) {
      await tap(label('create'));
      await find(label('back'));
      await tap(label('back'));
      await find(label('search'));
    }
  }
  const topItem = workbookRows(await screen())[0];
  assert.ok(topItem);
  await capture(mode + '-' + scale + '-overflow');
  const swipe = () => input('swipe', x, at(.85), x, at(.18), 380);
  await swipe();
  await delay(1200);
  const after = workbookRows(await screen());
  assert.notEqual(after[0].label, topItem.label);
  let last = after.at(-1);
  for (let pass = 0; pass < 5; pass++) {
    await swipe();
    await delay(1200);
    const end = workbookRows(await screen()).at(-1);
    if (last.label === end.label && last.bounds[3] === end.bounds[3]) {
      await capture(mode + '-' + scale + '-bottom');
      await tap(end.label);
      await find(label('back'));
      await tap(label('back'));
      await find(label('search'));
      return end.label;
    }
    last = end;
  }
  assert.fail('The last workbook did not come into view.');
}

export async function checkLists() {
  const last = await scrollList('light', '1.0');
  assert.equal(await scrollList('dark', '1.3'), last);
}
