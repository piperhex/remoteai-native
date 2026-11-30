import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

export async function verifyBrowserRetention(options) {
  const { adb, find, tap, nodes, screenshot, visit, back, activity, reports, input } = options;
  const names = ['one', 'two', 'three', 'four', 'five'];
  const loads = name => reports.filter(entry => entry.page === name).length;
  const select = async (name, count = 5) => {
    await tap(`管理标签页（${count}）`); await tap('搜索标签页');
    await input(name); await back();
    await tap(`Page ${name}`); await find(`Page ${name}`);
  };
  const initial = (await nodes()).find(node => /^管理标签页（\d+）$/.test(node['content-desc']));
  assert.ok(initial);
  await tap(initial['content-desc']); await tap('更多操作'); await tap('关闭全部标签页');
  for (const name of names) {
    if (name !== names[0]) await tap('新标签页');
    await visit(name);
    await tap(`draft-${name}`); await input(`draft-${name}-unsaved`); await back();
  }
  const originalLoads = names.map(loads);
  const app = activity.split('/')[0];
  const processId = await adb('shell', 'pidof', app);
  await tap('Return to fixture'); await tap('浏览器');
  await adb('shell', 'input', 'keyevent', '3'); await delay(1000);
  await adb('shell', 'am', 'start', '-W', '-n', activity);
  assert.equal(await adb('shell', 'pidof', app), processId, 'Backgrounding must retain the process');
  await find('draft-five-unsaved');
  for (const name of names) {
    await select(name); await find(`draft-${name}-unsaved`);
  }
  assert.deepEqual(names.map(loads), originalLoads, 'All five documents survive hiding and app backgrounding');
  await screenshot('android-light-font-1.0-five-retained-page');
  await tap('管理标签页（5）'); await find('搜索标签页');
  await screenshot('android-light-font-1.0-five-retained-tabs');
  await tap('返回网页');
  await verifyEviction({ ...options, names, loads, select });
}

async function verifyEviction({ adb, find, tap, screenshot, visit, activity, reports, names, loads, select, input, back }) {
  await select('one');
  await tap('新标签页'); await visit('six');
  await select('one', 6); await find('draft-one-unsaved');
  const beforeEviction = loads('two');
  await select('two', 6); await find('draft-two'); await delay(900);
  assert.equal(loads('two'), beforeEviction + 1, 'Only the least recently used page is reloaded');
  assert.ok((await find('访问地址')).text.endsWith('/two'));
  await screenshot('android-light-font-1.0-sixth-tab-eviction');
  await tap('管理标签页（6）'); await tap('搜索标签页'); await input('six'); await back();
  await tap('关闭 Page six'); await tap('返回网页');
  await tap('新标签页'); await visit('seven');
  await select('four', 6); await find('draft-four-unsaved');
  await screenshot('android-light-font-1.0-closed-tab-frees-capacity');
  const beforeRestart = reports.length;
  await adb('shell', 'am', 'start', '-W', '-S', '-n', activity);
  await find('发现'); await tap('浏览器'); await find('Page four'); await delay(900);
  assert.deepEqual(reports.slice(beforeRestart).map(entry => entry.page), ['four']);
  await find(`管理标签页（${names.length + 1}）`);
  console.log('Five drafts survive hiding/backgrounding; the sixth evicts LRU; restart loads only the selected tab.');
}
