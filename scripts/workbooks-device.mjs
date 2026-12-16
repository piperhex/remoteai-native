import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';

const { ANDROID_SERIAL: serial, WORKBOOK_SCREENSHOTS: output } = process.env;
assert.ok(serial && output, 'Select the physical device and a screenshot directory.');
const app = 'com.codexswitch.mobile.workbookstest';
const run = promisify(execFile);
const options = { timeout: 30000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
const adb = async (...args) => {
  if (args[0] === 'shell') args.splice(1, 0, '-n');
  return (await run('adb', ['-s', serial, ...args], options)).stdout.trim();
};

async function focused(expected) {
  const windows = await adb('shell', 'dumpsys', 'window');
  return windows.split('\n').some(line => line.includes('mCurrentFocus=') && line.includes(expected + '/'));
}

async function foreground(expected = app) {
  assert.ok(await focused(expected), 'The test application lost focus. Stop before sending input.');
}

export async function capture(name) {
  await foreground();
  await delay(350);
  const args = ['-s', serial, 'exec-out', 'screencap', '-p'];
  const { stdout } = await run('adb', args, { ...options, encoding: 'buffer' });
  await foreground();
  await writeFile(join(output, 'android-' + name + '.png'), stdout);
  console.log('Captured', name);
}

export async function screen(expected = app) {
  await foreground(expected);
  let xml;
  try { xml = await hierarchy(adb); }
  catch (error) {
    if (error.message !== 'Hierarchy read did not return XML.') throw error;
    xml = await adb('exec-out', 'cat', '/data/local/tmp/local/tmp/chat-live.xml');
    if (!xml.includes('<hierarchy')) throw error;
  }
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => {
    const node = Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(a => [a[1], a[2]]));
    return { text: node.text, label: node['content-desc'], package: node.package,
      type: node.class, bounds: node.bounds.match(/-?\d+/g).map(Number) };
  }).filter(node => node.package === expected);
}

export async function importExportedFile(name) {
  assert.match(name, /^Workbook\d+\.xlsx$/);
  const downloads = 'content://media/external/downloads';
  const where = '"_display_name=\'' + name + '\'"';
  const record = await adb('shell', 'content', 'query', '--uri', downloads,
    '--projection', '_id:owner_package_name:_size', '--where', where);
  assert.ok(!record.includes('\n') && record.includes('owner_package_name=' + app + ',')
    && Number(record.match(/_size=(\d+)/)?.[1]) > 0, 'Expected a single workbook from this test app.');
  await tap(label('import'));
  const picker = 'com.android.documentsui';
  for (let i = 0; i < 20 && !await focused(picker); i++) await delay(200);
  await delay(500);
  // Do not inspect or log unrelated picker entries. Only select this test's exact, unique export.
  const match = (await screen(picker)).find(row => row.text === name || row.label === name);
  assert.ok(match, 'The workbook export is missing from the picker.');
  const [l, t, r, b] = match.bounds;
  await foreground(picker);
  await adb('shell', 'input', 'tap', (l + r) >> 1, (t + b) >> 1);
  await delay(1300);
}

export async function clearTestExport(name) {
  assert.match(name, /^Workbook\d{8}\.xlsx$/);
  const downloads = zh['client.downloads.downloads'];
  const [,, width, height] = (await screen())[0].bounds;
  for (let attempt = 0; attempt < 4; attempt++) {
    if ((await screen()).some(row => row.text === downloads && row.bounds[3] - row.bounds[1] > 30)) break;
    await input('swipe', width >> 1, Math.round(height * .76), width >> 1, Math.round(height * .36), 400);
  }
  await tap(downloads);
  await find(name);
  await find(zh['client.chat.completed']);
  await capture('dark-1.3-download');
  const remove = zh['client.projectBrowser.deleted'];
  // The accessible button and its child text both say "Delete". Count only the button.
  const rows = (await screen()).filter(row => row.label === remove);
  assert.equal(rows.length, 1, 'Only clean up a single export belonging to this test.');
  const [left, top, right, bottom] = rows[0].bounds;
  await input('tap', (left + right) >> 1, (top + bottom) >> 1);
  await find(zh['client.downloads.deleteSelectedTitle'].replace('{count}', '1'));
  await tap(remove);
  await find(zh['client.mobile.noDownloadsYet']);
}

export async function find(name) {
  let items;
  for (let attempt = 0; attempt < 8; attempt++) {
    items = await screen();
    const match = items.findLast(item => !item.type.endsWith('ScrollView')
      && [item.text, item.label].some(text => text === name));
    if (match) return match;
    await delay(300);
  }
  console.log(items.slice(0, 44).map(row => [row.text?.slice(0, 32), row.label?.slice(0, 32), row.type, row.bounds]));
  throw new Error('Missing control ' + name);
}

export async function input(...args) {
  await foreground();
  await adb('shell', 'input', ...args.map(String));
}

export async function tap(name, hold = false) {
  const [l, t, r, b] = (await find(name)).bounds;
  const x = (l + r) >> 1, y = (t + b) >> 1;
  if (hold) await input('swipe', x, y, x, y, 720);
  else await input('tap', x, y);
}

export const label = key => zh['client.workbooks.' + key];
export async function density() {
  const value = (await adb('shell', 'wm', 'density')).match(/\d+/g)?.at(-1);
  assert.ok(value);
  return Number(value) / 160;
}

export async function launch(theme, scale) {
  await adb('shell', 'am', 'force-stop', app);
  await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
  await adb('shell', 'am', 'start', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
  await delay(1700);
  await tap(zh['client.discovery.title']);
  await find(label('title'));
  await capture(theme + '-' + scale + '-discovery');
  await tap(label('title'));
  await find(label('search'));
}

export async function exercise(flow) {
  await mkdir(output, { recursive: true });
  assert.ok((await adb('shell', 'pm', 'path', app)).includes('package:'));
  assert.notEqual(await adb('shell', 'getprop', 'ro.kernel.qemu'), '1');
  assert.ok(!(await adb('reverse', '--list')).includes('tcp:18427'), 'Another Android test is running.');
  await prepareHierarchy({ adb, output });
  const scale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
  try {
    await adb('shell', 'pm', 'grant', app, 'android.permission.POST_NOTIFICATIONS');
    await flow();
  } catch (error) {
    await capture('failure').catch(() => {});
    throw error;
  } finally {
    await adb('shell', 'am', 'force-stop', app).catch(() => {});
    const reset = scale === 'null' ? ['delete', 'system', 'font_scale'] : ['put', 'system', 'font_scale', scale];
    await adb('shell', 'settings', ...reset);
    assert.equal(await adb('shell', 'settings', 'get', 'system', 'font_scale'), scale);
  }
}
