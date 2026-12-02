import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const bounds = node => node.bounds.match(/\d+/g).map(Number);

export async function waitForActivityFontScale({ adb, app, scale }) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const activities = await adb('shell', 'dumpsys', 'activity', 'top', app);
    const activity = activities.split(`ACTIVITY ${app}/`).at(-1);
    const applied = activity.match(/mCurrentConfig=\{([\d.]+) /)?.[1];
    if (Number(applied) === Number(scale)) return;
    await delay(500);
  }
  throw new Error(`Android did not apply font scale ${scale} to the preview activity.`);
}

export async function verifySourcePreview({ adb, find, tap, nodes, screenshot, prefix, app, scale }) {
  await tap('代码预览.ts');
  await find('自动换行');
  const download = await find('下载');
  const tree = await nodes();
  const metadata = tree.find(node => /当前文件内容.*79/.test(node.text));
  assert.ok(metadata, 'The source reference is visible.');
  const label = bounds(metadata), action = bounds(download);
  assert.ok(label[2] <= action[0] && label[1] < action[3] && label[3] > action[1]);
  const nav = await find('聊天');
  const scroll = tree.find(node => node.class === 'android.widget.ScrollView'
    && node.scrollable === 'true' && bounds(node)[1] >= action[3]);
  assert.ok(scroll, 'Long source has a vertically scrollable code viewport.');
  const [left, top, right, bottom] = bounds(scroll);
  const footerGap = bounds(nav)[1] - bottom;
  assert.ok(top > action[3] && footerGap >= 0 && footerGap < (action[3] - action[1]));
  await waitForActivityFontScale({ adb, app, scale });
  await screenshot(`${prefix}-code`);
  const x = String(Math.round((left + right) / 2));
  await adb('shell', 'input', 'swipe', x, String(bottom - 40), x, String(top + 40), '480');
  await delay(400);
  assert.equal((await find('下载')).bounds, download.bounds);
  assert.equal((await find('聊天')).bounds, nav.bounds);
  await screenshot(`${prefix}-code-scrolled`);
  console.log(`${prefix}: the source fills the tab and scrolls below the pinned file actions.`);
  await tap('自动换行');
  let wrapped = false;
  for (let attempt = 0; attempt < 8 && !wrapped; attempt++) {
    const current = await nodes();
    wrapped = current.some(node => node['content-desc'] === '自动换行' && node.selected === 'true')
      && !current.some(node => node.class === 'android.widget.HorizontalScrollView' && bounds(node)[1] === top);
  }
  assert.ok(wrapped, 'Wrapping replaces the horizontal code viewport.');
  console.log(`${prefix}: line wrapping passed.`);
  const pressTransfer = () => adb('shell', 'input', 'tap', String(Math.round((action[0] + action[2]) / 2)),
    String(Math.round((action[1] + action[3]) / 2)));
  await pressTransfer();
  // Transfer progress continually updates accessibility. Pause at the same location before requesting an idle tree.
  await delay(1800);
  await pressTransfer();
  await find('继续下载');
  await tap('聊天'); await find('页面预览.html');
  await tap('浏览器'); await find('继续下载');
  console.log(`${prefix}: download, pause and tab navigation passed.`);
}
