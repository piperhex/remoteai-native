import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { checkLists, touchFormula } from './workbooks-touch.mjs';
import { capture, clearTestExport, density, exercise, find, importExportedFile, input, label, launch, screen,
  tap } from './workbooks-device.mjs';

async function editor() {
  await delay(2000);
  const elements = await screen();
  const web = elements.find(item => item.type === 'android.webkit.WebView');
  assert.ok(web, 'The native editor must mount a WebView.');
  const [left, top, right, bottom] = web.bounds;
  assert.ok(bottom - top > right - left, 'The editor must fill the phone.');
  return { left, top, width: right - left, height: bottom - top };
}

async function enterFormula() {
  const { left, top, width } = await editor();
  // The first row of the toolbar is 44dp tall, followed by the tabs and the formula field.
  const scale = await density();
  await input('tap', Math.round(left + width * .68), Math.round(top + scale * 114));
  await delay(800);
  await input('text', "'=SUM(12,8)'");
  await delay(400);
  await capture('light-1.0-formula');
  await input('keyevent', 'KEYCODE_ENTER');
  await delay(900);
  await capture('light-1.0-calculated');
}

async function checkFormula(tag) {
  const { left, top } = await editor();
  const scale = await density();
  // The saved selection is A2 after Enter. Re-select A1 to read the formula, not only its result.
  await input('tap', Math.round(left + scale * 53), Math.round(top + scale * 174));
  await find('=SUM(12,8)');
  await capture('dark-1.3-' + tag);
}

async function createWorkbook() {
  await launch('light', '1.0');
  await capture('light-1.0-list');
  await tap(label('create'));
  await editor();
  await capture('light-1.0-editor');
  await enterFormula();
  // Android consumes Back to hide the IME before delivering it to React Native.
  await input('keyevent', 4);
  await delay(700);
  if ((await screen()).some(item => item.label === label('back'))) {
    await capture('light-1.0-result');
    await tap(label('back'));
  }
  await find(label('search'));
  await capture('light-1.0-saved');
  const first = (await screen()).flatMap(item => [item.text, item.label]).find(value => /^工作簿\d+$/.test(value));
  assert.ok(first, 'Missing newly saved workbook');
  await tap(first, true);
  await find(label('rename'));
  await capture('light-1.0-menu');
  await tap(label('rename'));
  await tap(label('name'));
  await delay(600);
  await input('keycombination', 'KEYCODE_CTRL_LEFT', 'KEYCODE_A');
  const name = 'Workbook' + Date.now().toString().slice(-8);
  await input('text', name);
  await find(name);
  await capture('light-1.0-rename');
  await input('keyevent', 'KEYCODE_ENTER');
  await find(name);
  await tap(zh['client.discovery.back']);
  await find(zh['client.discovery.ssh']);
  return name;
}

async function search(name, tag) {
  await tap(label('search'));
  await input('text', name);
  await delay(500);
  await input('keyevent', 4);
  await delay(600);
  const matches = (await screen()).filter(row => row.label === name);
  assert.ok(matches.length, 'Search must find the saved workbook.');
  await capture(tag + '-search');
  return matches.length;
}

async function deleteImportedCopy(name) {
  await launch('dark', '1.3');
  assert.equal(await search(name, 'dark-1.3'), 2);
  await tap(name, true);
  await find(label('delete'));
  await capture('dark-1.3-menu');
  await tap(label('delete'));
  await find(label('confirmSyncedDelete').replace('{name}', name));
  await capture('dark-1.3-delete');
  await tap(label('delete'));
  await delay(700);
  assert.equal((await screen()).filter(row => row.label === name).length, 1);
  await capture('dark-1.3-short');
}

await exercise(async () => {
  const name = await createWorkbook();
  console.log('Reopening', name);
  await launch('dark', '1.3');
  await find(name);
  await capture('dark-1.3-list');
  await tap(name);
  await checkFormula('editor');
  await tap(label('export'));
  await find(zh['client.downloads.addedToDownloads']);
  await capture('dark-1.3-exported');
  await input('keyevent', 4);
  await find(label('search'));
  await importExportedFile(name + '.xlsx');
  await checkFormula('imported');
  await input('keyevent', 4);
  await find(label('search'));
  const matches = (await screen()).filter(row => row.label === name);
  assert.equal(matches.length, 2, 'Import must create another workbook.');
  await tap(zh['client.discovery.back']);
  await find(zh['client.discovery.ssh']);
  await clearTestExport(name + '.xlsx');
  await deleteImportedCopy(name);
  await launch('light', '1.0');
  assert.equal(await search(name, 'light-1.0'), 1);
  await touchFormula(name);
  await checkLists();
});
