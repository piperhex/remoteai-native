import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';

// Use -PtotpTest=true with discovery-back-fixture.init.gradle on an available test device.
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Select the dedicated Android test device.');
const app = 'com.codexswitch.mobile.totptest';
const output = process.env.TOTP_OUTPUT || '.codex-tmp/totp';
const port = 18427;
const run = promisify(execFile);
const execute = async (args, encoding) => (await run('adb', ['-s', serial, ...args], {
  encoding, timeout: 35000, windowsHide: true, maxBuffer: 16 * 1024 * 1024,
})).stdout;
const adb = async (...args) => (await execute(args, 'utf8')).trim();
const shell = (...args) => adb('shell', ...args);
const email = 'olivia@example.test';
const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const otherFields = { alias: 'Personal', password: 'fixture', phoneNumber: '5550101' };
const account = {
  accountSource: 'codex', id: 'matching', email, note: 'Original note', expiresAt: '2030-07-16',
  metadataEditable: true, plan: 'Plus', active: false, usage: { primary: null, secondary: null },
  privateDetails: { ...otherFields, totpSecret: '' },
};
let theme;
let added;
let current;
let writes;
let failSave;

async function handle(request, response) {
  const url = new URL(request.url, 'http://127.0.0.1');
  const details = '/sync/accounts/matching/details';
  if (url.pathname === details && request.method === 'PATCH') {
    let data = '';
    for await (const chunk of request) data += chunk;
    if (failSave) {
      response.writeHead(409, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ message: 'Fixture conflict' }));
      return;
    }
    writes++;
    current = { ...current, ...JSON.parse(data) };
  }
  const routes = {
    '/fixture/config': { theme }, '/sync/accounts/summary': { accounts: added ? [current] : [] },
    [details]: current, '/api/v1/notes': { entries: [] }, '/api/v1/boards': { entries: [] },
    '/api/v1/workbooks': { entries: [] }, '/devices': { devices: [] }, '/devices/providers': { providers: [] },
    '/auth/me': { id: 'discovery', email: 'discovery@example.test', role: 'user' },
    '/sync/ssh-profiles': [], '/sync/totp': { entries: [], tombstones: [], modifiedAt: null },
    '/api/mailbox/providers': { providers: ['qq'] }, '/api/mailbox/accounts': { accounts: [] },
  };
  response.writeHead(url.pathname in routes ? 200 : 503, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(routes[url.pathname] ?? { message: 'Fixture service unavailable' }));
}

async function foreground() {
  const windows = await shell('dumpsys', 'window');
  assert.ok(windows.split('\n').some(line => line.includes('mCurrentFocus=') && line.includes(app)),
    'The isolated application must remain in the foreground.');
}

async function readHierarchy() {
  try { return await hierarchy(adb); }
  catch (error) {
    if (!/daemon|device offline|device.*not found/i.test(String(error))) throw error;
    await delay(1000);
    await foreground();
    if (!(await adb('reverse', '--list')).includes('tcp:' + port)) {
      await adb('reverse', 'tcp:' + port, 'tcp:' + port);
    }
    return hierarchy(adb);
  }
}

async function scrollDown() {
  const [, width, height] = [...(await shell('wm', 'size')).matchAll(/(\d+)x(\d+)/g)].at(-1);
  const x = String(Math.round(width / 2));
  await foreground();
  await shell('input', 'swipe', x, String(Math.round(height * .78)), x, String(Math.round(height * .32)), '420');
  await delay(700);
}

async function find(key, input = false, focused = false) {
  const name = key === 'client.accounts.accountDetailsFor' ? 'ol****@example.test' : 'ChatGPT';
  const label = zh[key]?.replace('{value1}', name);
  assert.ok(label, key);
  for (let step = 0; step < 15; step++) {
    await foreground();
    const xml = await readHierarchy();
    const nodes = [...xml.matchAll(/<node\b([^>]*)>/g)].map(match =>
      Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attr => [attr[1], attr[2]])));
    const target = nodes.findLast(item => (!input || item.class === 'android.widget.EditText')
      && (!focused || item.focused === 'true' && item.password === 'true')
      && (key !== 'client.accounts.copyCurrentCode' || item.enabled === 'true')
      && [item.text, item['content-desc']].includes(label));
    if (target) return [...target.bounds.matchAll(/\d+/g)].map(match => Number(match[0]));
    if (key === 'client.discovery.twoFactor' && step === 1) await scrollDown();
    await delay(250);
  }
  throw new Error('Missing ' + key);
}

async function tap(key, input = false) {
  const [x, y, right, bottom] = await find(key, input);
  await foreground();
  await shell('input', 'tap', String((x + right) >> 1), String((y + bottom) >> 1));
  await delay(450);
}

async function enterCredentials() {
  await tap('client.totpBinding.email', true);
  await foreground();
  await shell('input', 'text', email);
  await delay(650);
  await capture('email');
  await foreground();
  await shell('input', 'keyevent', 'KEYCODE_ENTER');
  await find('client.mobile.secretKey', true, true);
  await foreground();
  await shell('input', 'text', secret);
  await delay(1500);
  await capture('keyboard');
  await foreground();
  await shell('input', 'keyevent', 'KEYCODE_ENTER');
  await delay(600);
}

async function capture(name) {
  await delay(500);
  await foreground();
  const bytes = await execute(['exec-out', 'screencap', '-p'], 'buffer');
  await writeFile(path.join(output, 'android-' + theme + '-' + name + '.png'), bytes);
  console.log(theme, name);
}

async function launch() {
  await shell('am', 'force-stop', app);
  await shell('am', 'start', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
  await delay(1200);
}

async function enter() {
  await tap('client.discovery.title');
  await tap('client.discovery.twoFactor');
  await find('client.app.2faCodes');
}

async function addPendingKey() {
  await launch();
  await enter();
  await tap('client.shared.add');
  await tap('client.app.addManually');
  await find('client.totpBinding.official');
  await capture('custom');
  await tap('client.totpBinding.official');
  await enterCredentials();
  await capture('preset');
  await scrollDown();
  await find('client.mobile.choose15120SecondsUsually30');
  await capture('settings');
  await tap('client.projectBrowser.save');
  await find('client.totpBinding.pending');
  await capture('pending');
  await tap('client.discovery.back');
  await find('client.discovery.twoFactor');
  added = true;
  await launch();
  await find('client.totpBinding.title');
  await capture('prompt');
  assert.equal(writes, 0);
}

async function verifyChoice() {
  if (theme === 'light') {
    await tap('client.totpBinding.keep');
    await delay(900);
    await launch();
    await enter();
    await find('client.settings.manage2faKeyFor');
    await capture('declined');
    assert.equal(writes, 0);
    await tap('client.settings.manage2faKeyFor');
    await tap('client.settings.editKey');
    await tap('client.totpBinding.official');
    await tap('client.projectBrowser.save');
    await find('client.totpBinding.title');
  } else {
    failSave = true;
    await tap('client.totpBinding.confirm');
    await find('client.totpBinding.failed');
    await capture('retry');
    assert.equal(writes, 0);
    assert.equal(current.privateDetails.totpSecret, '');
    failSave = false;
  }
  await tap('client.totpBinding.confirm');
  await delay(1000);
  assert.equal(writes, 1);
  assert.deepEqual(current, { ...account, privateDetails: { ...otherFields, totpSecret: secret } });
  if (theme === 'dark') await enter();
  await find('client.totpBinding.bound');
  await capture('linked');
}

async function verifyIndependentDeletion() {
  await tap('client.settings.manage2faKeyFor');
  await tap('client.settings.deleteKey');
  await find('client.totpBinding.deleteCopy');
  await capture('remove');
  await tap('client.projectBrowser.deleted');
  await find('client.app.no2faKeysYet');
  assert.equal(writes, 1);
  assert.equal(current.privateDetails.totpSecret, secret);
  await tap('client.discovery.back');
  await find('client.discovery.twoFactor');
  await tap('client.app.accounts');
  await tap('client.accounts.accountDetailsFor');
  await find('client.accounts.accountDetails');
  await scrollDown();
  await find('client.accounts.copyCurrentCode');
  await find('client.accounts.viewFullNote');
  await capture('note');
}

async function verify(scale) {
  theme = scale === '1.0' ? 'light' : 'dark';
  current = account;
  writes = 0;
  failSave = false;
  added = false;
  await shell('settings', 'put', 'system', 'font_scale', scale);
  assert.equal(Number(await shell('settings', 'get', 'system', 'font_scale')), Number(scale));
  await addPendingKey();
  await verifyChoice();
  await verifyIndependentDeletion();
}

assert.equal(await shell('getprop', 'ro.kernel.qemu') === '1', false, 'Use a physical Android device.');
assert.match(await shell('pm', 'path', app), /^package:/);
assert.ok(!(await adb('reverse', '--list')).includes('tcp:' + port), 'Fixture port already in use.');
await mkdir(output, { recursive: true });
await prepareHierarchy({ adb, output });
const originalScale = await shell('settings', 'get', 'system', 'font_scale');
const server = createServer(handle);
await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
try {
  await adb('reverse', 'tcp:' + port, 'tcp:' + port);
  for (const scale of ['1.0', '1.3']) {
    // This package only ever contains synthetic data from the local fixture.
    assert.equal(await shell('pm', 'clear', app), 'Success');
    await shell('pm', 'grant', app, 'android.permission.POST_NOTIFICATIONS');
    await verify(scale);
  }
} catch (error) {
  await capture('failure').catch(() => {});
  throw error;
} finally {
  await shell('am', 'force-stop', app);
  await shell('settings', 'put', 'system', 'font_scale', originalScale);
  await adb('reverse', '--remove', 'tcp:' + port);
  server.close();
  server.closeAllConnections();
}
