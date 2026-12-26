import assert from 'node:assert/strict';
import zh from '@remoteai/i18n/catalogs/client/zh';

async function copyCode({ state, tap, find, capture, screen }, example) {
  const count = (await state('clipboard')).noteCopies.length;
  const label = zh['client.chat.copyCode'];
  assert.ok((await screen()).some(row => row.type.endsWith('Button') && [row.label, row.text].includes(label)));
  await tap(label, true);
  await find(zh['client.chat.copied'], true);
  await capture(example + '-copied');
  const { noteCopies } = await state('clipboard');
  assert.equal(noteCopies.length, count + 1);
  assert.equal(noteCopies.at(-1), 'const stops = ["老码头", "河畔书店"]\nconsole.log(stops.join(" → "))');
}

async function findInNote({ capture, dismissKeyboard, find, input, tap, label, screen }, example) {
  const matchCase = zh['client.projectBrowser.matchCase'];
  await tap(zh['client.projectBrowser.find'], true);
  await find(matchCase, true);
  await input('text', 'STOPS');
  await dismissKeyboard();
  await find('1 / 2', true);
  await tap(matchCase, true);
  await find('0 / 0', true);
  await tap(matchCase, true);
  await find('1 / 2', true);
  await tap(zh['client.projectBrowser.next'], true);
  await find('2 / 2', true);
  await capture(example + '-find-input');
  await dismissKeyboard();
  await find('2 / 2', true);
  await capture(example + '-find');
  await input('keyevent', 'KEYCODE_BACK');
  await find(label('outline'), true);
  assert.equal((await screen()).some(row => row.text === matchCase || row.label === matchCase), false);
}

async function selectCodeMatch({ capture, dismissKeyboard, find, input, tap, label }, example) {
  // Reopen the last query and use the keyboard to select its first match in editable code.
  await tap(zh['client.projectBrowser.find'], true);
  await find('1 / 2', true);
  await dismissKeyboard();
  await input('keyevent', 'KEYCODE_ESCAPE');
  await find(label('outline'), true);
  await dismissKeyboard();
  await capture(example + '-selection');
  await tap(label('words'), true);
  await find(label('selection'), true);
  await find('5');
  await find('365');
  await capture(example + '-selected-stats');
  await input('keyevent', 'KEYCODE_BACK');
  await find(label('outline'), true);
}

async function shortNote(driver, short, example) {
  const { label, find, input, tap, capture } = driver;
  const back = () => input('keyevent', 'KEYCODE_BACK');
  await tap(short);
  await find(label('outline'), true);
  await capture(example + '-sample');
  await tap(label('outline'), true);
  await find('返程', true);
  await capture(example + '-fit');
  await tap('返程', true);
  await find(label('outline'), true);
  await capture(example + '-jump');
  await tap(label('words'), true);
  await find(label('readingTime'), true);
  await find('170', true);
  await find('365', true);
  await find('31', true);
  await capture(example + '-stats');
  await back();
  await find(label('outline'), true);
  await tap(label('writingModes'), true);
  await tap(label('typewriterMode'), true);
  await tap(label('focusMode'), true);
  await capture(example + '-modes');
  await back();
  await findInNote(driver, example);
  await copyCode(driver, example);
  await selectCodeMatch(driver, example);
  await tap(label('back'));
  await find(label('search'));
}

async function longNote({ label, screen, find, input, tap, capture }, long, example) {
  await tap(long);
  await find(label('outline'), true);
  await tap(label('outline'), true);
  await find('第 1 站', true);
  await capture(example + '-overflow');
  const view = (await screen()).find(row => row.type.endsWith('WebView'));
  assert.ok(view);
  const [l, t, r, b] = view.bounds;
  const x = (l + r) >> 1;
  for (let i = 0; i < 7; i++) {
    await input('swipe', x, Math.round(b - .23 * (b - t)), x, Math.round(b - .55 * (b - t)), 210);
  }
  const last = await find('第 36 站', true);
  assert.ok(last.bounds[1] > t && last.bounds[3] < b && last.bounds[3] > last.bounds[1]);
  assert.ok(last.type.endsWith('Button'));
  await capture(example + '-end');
  await tap('第 36 站', true);
  await find(label('outline'), true);
  await capture(example + '-last');
  await input('keyevent', 'KEYCODE_BACK');
  await find(label('search'));
}

export async function checkNoteReading(driver, short, long) {
  const { adb, launch, state } = driver;
  for (const [theme, scale] of [['light', '1.0'], ['dark', '1.3'], ['dark', '1.0'], ['light', '1.3']]) {
    await launch(theme, scale);
    assert.equal(Number(await adb('shell', 'settings', 'get', 'system', 'font_scale')), Number(scale));
    const example = 'reading-' + theme + '-' + scale;
    await shortNote(driver, short, example);
    await longNote(driver, long, example);
    if (theme === 'light' && scale === '1.0') await state('offline');
  }
}
