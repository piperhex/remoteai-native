import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { seedMap } from './mind-map-files-android.mjs';

// Exercise the Android file picker using only files just exported by the isolated test application.
const downloads = 'content://media/external/downloads';
const picker = 'com.android.documentsui';

function document(title) {
  const sheet = { id: 'plan', name: title, layout: 'right', marks: [{ id: 'review', note: 'Review' }] };
  return { id: 'remoteai_workbook_v2', topic: 'RemoteAI/MindMap/2', children: [
    { id: sheet.id, topic: '春季发布', children: [
      { id: 'review', topic: '方案评审' }, { id: 'launch', topic: '正式上线' },
    ] },
    { id: 'remoteai_index_0', topic: JSON.stringify([sheet]) },
  ] };
}

async function chooseFile({ adb, screen, foreground }, name) {
  async function tapItem(item) {
    const [l, t, r, b] = item.bounds;
    await foreground(picker);
    await adb('shell', 'input', 'tap', String((l + r) >> 1), String((t + b) >> 1));
  }
  try {
    await delay(1100);
    const list = await screen(picker);
    const match = row => row.id === 'android:id/title' && row.text === name;
    let item = list.find(match);
    // Some document providers exclude unfamiliar MIME types from Recents.
    if (!item) {
      const search = list.find(row => row.id === picker + ':id/option_menu_search');
      assert.ok(search, 'The picker must support searching downloads');
      await tapItem(search);
      await delay(550);
      await foreground(picker);
      await adb('shell', 'input', 'text', name);
      await foreground(picker);
      await adb('shell', 'input', 'keyevent', 'KEYCODE_ENTER');
      for (let attempt = 0; attempt < 4 && !item; attempt++) {
        await delay(550);
        item = (await screen(picker)).find(match);
      }
    }
    assert.ok(item, 'Exported fixture not found in the document picker');
    await tapItem(item);
    await delay(1100);
  } catch (error) {
    for (let i = 0; i < 3; i++) {
      try { await foreground(picker); } catch { break; }
      await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
      await delay(450);
    }
    throw error;
  }
}

async function removeDownload(adb, id) {
  assert.match(id, /^\d+$/);
  const uri = downloads + '/' + id;
  // MediaStore needs a package identity. Drop privileges on rooted test devices.
  if (await adb('shell', 'id', '-u') === '0') {
    assert.equal(await adb('shell', 'su', '2000', '-c', "'id -u'"), '2000');
    await adb('shell', 'su', '2000', '-c', "'content delete --uri " + uri + "'");
  } else await adb('shell', 'content', 'delete', '--uri', uri);
}

async function scrollUntil({ adb, foreground, screen }, name, back = false) {
  const size = await adb('shell', 'wm', 'size');
  const [width, height] = size.match(/(\d+)x(\d+)/g).at(-1).split('x').map(Number);
  const x = String(Math.round(width / 2));
  const low = String(Math.round(height * .76)), high = String(Math.round(height * .32));
  for (let i = 0; i < 5; i++) {
    if ((await screen()).some(row => row.text === name && row.bounds[3] - row.bounds[1] > 30)) break;
    await foreground();
    await adb('shell', 'input', 'swipe', x, back ? high : low, x, back ? low : high, '410');
    await delay(500);
  }
}

async function showDownloads(controls, name) {
  const { tap, find } = controls;
  await tap(zh['client.discovery.back']);
  const downloads = zh['client.downloads.downloads'];
  await scrollUntil(controls, downloads);
  await tap(downloads);
  await find(name);
  await find(zh['client.chat.completed']);
}

async function manageDownload(controls, name, expected, label) {
  const { launch, tap, find, capture, label: t, screen } = controls;
  await launch();
  await showDownloads(controls, name);
  await find(t('title'));
  await capture(label + '-downloads');
  await tap(zh['client.portForwarding.open']);
  await find(zh['client.composer.defaultApp']);
  await capture(label + '-downloads-menu');
  await tap(t('title'));
  await find(expected);
  await find('春季发布');
  await find('正式上线');
  await find(t('synced'));
  await capture(label + '-downloads-opened');
  await tap(t('backToFiles'));
  await showDownloads(controls, name);
  assert.equal((await screen()).filter(row => row.text === name).length, 1);
  await tap(zh['client.projectBrowser.deleted']);
  await find(zh['client.downloads.keep']);
  await tap(zh['client.projectBrowser.deleted']);
  await find(zh['client.mobile.noDownloadsYet']);
  await tap(zh['client.discovery.back']);
  await tap(t('title'));
  await find(expected);
}

function lookup(adb, name) {
  assert.match(name, /^Map[0-9a-f]+\.(rmind|xmind|png|md)$/);
  return adb('shell', 'content', 'query', '--uri', downloads, '--projection',
    '_id:owner_package_name', '--where', '"_display_name=\'' + name + '\'"');
}

async function roundTrip(controls, title, format, label) {
  const { app, adb, capture, find, tap, label: t } = controls;
  const name = title + '.' + format;
  const query = () => lookup(adb, name);
  assert.equal(await query(), 'No result found.');
  await tap(title);
  await find('春季发布');
  await tap(t('newSheet'));
  await tap(t('export'));
  await find(t('exportRmind'));
  if (format === 'rmind') await capture(label + '-export');
  await tap(t(format === 'rmind' ? 'exportRmind' : 'exportXmind'));
  await capture(label + '-' + format + '-hint');
  await find(zh['client.downloads.addedToDownloads']);
  const record = await query();
  const id = record.match(/_id=(\d+),/)?.[1];
  assert.ok(id && record.endsWith('owner_package_name=' + app), 'No download owned by the isolated app');
  try {
    await tap(t('backToFiles'));
    await tap(t('importMap'));
    await chooseFile(controls, name);
    const numbered = n => t('sheetNumber').replace('{name}', title).replace('{n}', String(n));
    const copy = numbered(format === 'rmind' ? 2 : 4);
    await find(copy);
    await find('春季发布');
    await find('正式上线');
    assert.ok((await controls.screen()).some(row => row.text.startsWith('方案评审')));
    await find(t('synced'));
    await capture(label + '-' + format);
    await tap(t('backToFiles'));
    await find(copy);
    await find(title);
    await manageDownload(controls, name, numbered(format === 'rmind' ? 3 : 5), label + '-' + format);
    assert.equal(await query(), 'No result found.');
  } finally {
    if (await query() === record) await removeDownload(adb, id);
    assert.equal(await query(), 'No result found.');
  }
}

async function checkDownloadList(controls, title, label) {
  const { adb, app, tap, find, capture, label: t } = controls;
  const formats = ['Rmind', 'Xmind', 'Md', 'Png'];
  const names = formats.map(extension => title + '.' + extension.toLowerCase());
  for (const name of names) assert.equal(await lookup(adb, name), 'No result found.');
  try {
    await tap(title);
    await find('春季发布');
    for (const format of formats) {
      await tap(t('newSheet'));
      await tap(t('export'));
      await tap(t('export' + format));
      await find(zh['client.downloads.addedToDownloads']);
    }
    await tap(t('backToFiles'));
    await showDownloads(controls, names.at(-1));
    await find(zh['client.downloads.tasks'].replace('{count}', '4'));
    for (const name of names) assert.ok((await lookup(adb, name)).endsWith('owner_package_name=' + app));
    await capture(label + '-downloads-top');
    await scrollUntil(controls, names[0]);
    await find(names[0]);
    await capture(label + '-downloads-bottom');
    await scrollUntil(controls, zh['client.downloads.selectAll'], true);
    await tap(zh['client.downloads.selectAll']);
    await tap(zh['client.downloads.deleteSelectedCount'].replace('{count}', '4'));
    await find(zh['client.downloads.keep']);
    await tap(zh['client.projectBrowser.deleted']);
    await find(zh['client.mobile.noDownloadsYet']);
    await tap(zh['client.discovery.back']);
    await tap(t('title'));
    await find(title);
    for (const name of names) assert.equal(await lookup(adb, name), 'No result found.');
  } finally {
    for (const name of names) {
      const record = await lookup(adb, name);
      const id = record.match(/_id=(\d+),/)?.[1];
      if (id && record.endsWith('owner_package_name=' + app)) await removeDownload(adb, id);
    }
  }
}

export async function checkExchange(controls, label) {
  const { launch, tap, find, label: t, capture, foreground, adb } = controls;
  const title = 'Map' + randomBytes(3).toString('hex');
  seedMap(title, document(title));
  await launch();
  await find(title);
  await find(t('importMap'));
  await capture(label + '-library');
  await checkDownloadList(controls, title, label);
  await roundTrip(controls, title, 'rmind', label);
  await roundTrip(controls, title, 'xmind', label);
  await tap(title, true);
  await find(t('saveRmind'));
  await capture(label + '-options');
  for (let i = 0; i < 2; i++) {
    await foreground();
    await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
    await delay(450);
  }
  await find(t('title'));
  await capture(label + '-back');
}
