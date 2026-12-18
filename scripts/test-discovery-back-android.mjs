import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';

// Build with scripts/discovery-back-fixture.init.gradle, install its isolated APK, then run on a free device.
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to an exclusively available physical Android device.');
const port = 18427;
const extrasOnly = process.env.DISCOVERY_BACK_EXTRAS === '1';
const buttonsOnly = process.env.DISCOVERY_BACK_BUTTONS === '1';
// Build the tab-only fixture with -PdiscoveryTabsTest=true to isolate it from existing local maps.
const tabsOnly = process.env.DISCOVERY_BACK_TABS === '1';
// Use -PdiscoveryClicksTest=true for click reporting and legacy-server coverage.
const clicksOnly = process.env.DISCOVERY_BACK_CLICKS === '1';
const exerciseGestures = !tabsOnly && !clicksOnly;
const fixture = clicksOnly ? 'discoveryclicks' : tabsOnly ? 'discoverytabs' : 'discoveryback';
const app = `com.codexswitch.mobile.${fixture}test`;
const sampleMap = { id: 'main', name: '项目规划', revision: 1, modified: 1 };
const sampleTopic = '周五评审';
const MIUI_BACK_BUTTON_WIDTH_FRACTION = 0.78;
const AOSP_BACK_BUTTON_WIDTH_FRACTION = 0.22;
const AOSP_NAVIGATION_OVERLAY = 'com.android.internal.systemui.navbar.';
const suite = clicksOnly ? 'discovery-clicks' : 'discovery-back';
const output = fileURLToPath(new URL(`../.codex-tmp/${suite}/${serial}/`, import.meta.url));
const run = promisify(execFile);
const adb = async (...args) => (await run('adb', ['-s', serial, ...args], {
  timeout: 30_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024,
})).stdout.trim();
const entries = [
  ['lounge', 'client.lounge.title'], ['downloads', 'client.downloads.downloads'],
  ['totp', 'client.discovery.twoFactor'], ['mailbox', 'client.mail.title'], ['notes', 'client.notes.title'],
  ['workbooks', 'client.workbooks.title'], ['mind-map', 'client.mindMap.title'], ['boards', 'client.boards.title'],
  ['port-mappings', 'client.portForwarding.portMapping'],
  ['ports', 'client.portManager.title'],
  ['devices', 'client.app.devices'], ['files', 'client.projectBrowser.browseFiles'], ['ssh', 'client.discovery.ssh'],
  ['token-summary', 'client.chat.tokenSummary'],
].map(([id, key]) => ({ id, label: zh[key] }));
const matches = (node, label) => node.text === label || node['content-desc'] === label;
async function nodes() {
  let xml;
  try { xml = await hierarchy(adb); }
  catch (error) {
    // Only retry the read when the shared ADB daemon temporarily disconnects.
    if (!/daemon|device offline|device.*not found/i.test(String(error))) throw error;
    await delay(1000);
    xml = await hierarchy(adb);
  }
  await writeFile(path.join(output, 'latest.xml'), xml);
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => {
    const node = Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)]
      .map(attribute => [attribute[1], attribute[2]]));
    node.rect = [...node.bounds.matchAll(/\d+/g)].map(value => Number(value[0]));
    return node;
  });
}
async function foreground() {
  const windows = await adb('shell', 'dumpsys', 'window');
  assert.ok(windows.split('\n').some(line => line.includes('mCurrentFocus=') && line.includes(app)),
    'The isolated app must remain in front; stop injecting touches if another app takes over.');
}
async function find(label) {
  for (let attempt = 0; attempt < 25; attempt++) {
    const node = (await nodes()).findLast(value => matches(value, label));
    if (node) return node;
    await delay(200);
  }
  throw new Error(`Missing control: ${label}`);
}
async function tapNode(node, settle = 300) {
  await foreground();
  const [left, top, right, bottom] = node.rect;
  await adb('shell', 'input', 'tap', String((left + right) >> 1), String((top + bottom) >> 1));
  await delay(settle);
}
const tap = async label => tapNode(await find(label));
async function screenshot(name) {
  const { stdout } = await run('adb', ['-s', serial, 'exec-out', 'screencap', '-p'],
    { encoding: 'buffer', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  await writeFile(path.join(output, `${name}.png`), stdout);
}
async function systemBack(method) {
  await foreground();
  if (method === 'key') await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
  else if (method === 'button') {
    const current = await nodes();
    const button = current.find(node => node['resource-id'] === 'com.android.systemui:id/back');
    if (button) await tapNode(button);
    else {
      // Android can omit SystemUI from the app hierarchy. Target the OS bar on the primary display.
      const bar = current.find(node => node['resource-id'] === 'android:id/navigationBarBackground');
      const bounds = bar?.rect ?? await systemBarBounds();
      const [left, top, right, bottom] = bounds;
      const fraction = miui ? MIUI_BACK_BUTTON_WIDTH_FRACTION : AOSP_BACK_BUTTON_WIDTH_FRACTION;
      const x = Math.round(left + (right - left) * fraction);
      await adb('shell', 'input', 'tap', String(x), String((top + bottom) >> 1));
    }
  } else {
    const display = await adb('shell', 'wm', 'size');
    const [, width, height] = [...display.matchAll(/(\d+)x(\d+)/g)].at(-1);
    const y = String(Math.round(Number(height) * 0.5));
    const start = method === 'right' ? Number(width) - 2 : 2;
    const end = Number(width) * (method === 'right' ? 0.4 : 0.6);
    await adb('shell', 'input', 'swipe', String(start), y, String(Math.round(end)), y, '350');
  }
  await delay(500);
}
async function systemBarBounds() {
  const display = await adb('shell', 'wm', 'size');
  const [, width, height] = [...display.matchAll(/(\d+)x(\d+)/g)].at(-1);
  const windows = await adb('shell', 'dumpsys', 'window');
  const bar = [...windows.matchAll(/type=navigationBars frame=\[(\d+),(\d+)\]\[(\d+),(\d+)\] visible=true/g)]
    .find(match => match[3] === width && match[4] === height && Number(match[2]) > Number(height) / 2);
  assert.ok(bar, 'The bottom system navigation bar must have visible bounds on the primary display');
  return bar.slice(1).map(Number);
}
async function assertDiscovery() {
  await foreground();
  // These independent rows are present together only on Discover, including after Token Usage closes.
  await find(zh['client.mail.title']);
  await find(zh['client.notes.title']);
  await find(zh['client.mindMap.title']);
}

async function openEntry(label) {
  const rows = await nodes();
  const row = rows.find(node => matches(node, label) && node.rect[3] > node.rect[1]);
  if (row) return tapNode(row);
  const list = rows.find(node => node.scrollable === 'true' && matches(node, zh['client.discovery.title']));
  assert.ok(list, 'Expected a scrollable Discover list');
  const [left, top, right, bottom] = list.rect;
  const x = String((left + right) >> 1), inset = Math.round((bottom - top) / 5);
  await foreground();
  await adb('shell', 'input', 'swipe', x, String(bottom - inset), x, String(top + inset), '420');
  await delay(500);
  await tap(label);
}

const passed = [];
async function swipeFromAccounts() {
  const size = await adb('shell', 'wm', 'size');
  const [, width, height] = [...size.matchAll(/(\d+)x(\d+)/g)].at(-1);
  const y = String(Math.round(Number(height) / 2));
  await foreground();
  await adb('shell', 'input', 'swipe', String(Math.round(width * .8)), y, String(Math.round(width * .2)), y, '350');
}

async function verifyMapDraft(mode) {
  await tap(zh['client.mindMap.newFrom']);
  await find(zh['client.mindMap.createFile']);
  await foreground();
  await adb('shell', 'input', 'text', 'Weekend');
  if ((await adb('shell', 'dumpsys', 'input_method')).includes('mInputShown=true')) await systemBack('key');
  const draft = (await nodes()).find(node => node.class === 'android.widget.EditText' && node.text.includes('Weekend'));
  assert.ok(draft, 'The map name must be editable before leaving Discover');
  await tap(zh['client.configLabels.browser']);
  await tap(zh['client.discovery.title']);
  await find(draft.text);
  const otherTabs = ['client.configLabels.browser', 'client.app.settings', 'client.app.chat', 'client.app.accounts'];
  for (const label of otherTabs) {
    await tap(zh[label]);
    assert.equal((await find(zh[label])).selected, 'true');
  }
  // The hidden editor must not handle Back on behalf of the active tab.
  await systemBack('key');
  assert.equal((await find(zh['client.app.chat'])).selected, 'true');
  await tap(zh['client.app.accounts']);
  await swipeFromAccounts();
  await find(draft.text);
  await screenshot(`${mode}-map-draft`);
  await tap(zh['client.mindMap.cancel']);
}

async function verifyDiscoveryTabs(mode) {
  const discover = zh['client.discovery.title'];
  const accounts = zh['client.app.accounts'];
  const maps = zh['client.mindMap.library'];
  await tap(zh['client.mindMap.title']);
  await find(maps);
  await find(sampleMap.name);
  await screenshot(`${mode}-map-open`);
  await tap(accounts);
  await find(zh['client.mobile.noAccountsToDisplayYet']);
  await screenshot(`${mode}-accounts`);
  await tap(discover);
  await find(maps);
  assert.equal((await find(discover)).selected, 'true');
  await screenshot(`${mode}-map-resumed`);
  await verifyMapDraft(mode);
  await find(maps);
  // Start the editor and immediately switch tabs, without waiting for the new WebView to render.
  const accountTab = await find(accounts);
  await tapNode(await find(sampleMap.name), 0);
  await tapNode(accountTab);
  assert.equal((await find(accounts)).selected, 'true');
  await tap(discover);
  await find(zh['client.mindMap.backToFiles']);
  await find(sampleTopic);
  await screenshot(`${mode}-map-editor`);
  await tap(zh['client.mindMap.backToFiles']);
  await find(maps);
  await tap(discover);
  await assertDiscovery();
  await screenshot(`${mode}-map-reselected`);
  await tap(accounts);
  await tap(discover);
  await assertDiscovery();
  await tap(zh['client.mail.title']);
  await find(zh['client.mail.emptyTitle']);
  await tap(zh['client.mail.addAccount']);
  await find(zh['client.mail.chooseProvider']);
  await tap(accounts);
  await tap(discover);
  await find(zh['client.mail.chooseProvider']);
  await screenshot(`${mode}-mail-resumed`);
  await systemBack('key');
  await find(zh['client.mail.emptyTitle']);
  await systemBack('key');
  await assertDiscovery();
  await tap(accounts);
  await tap(discover);
  await assertDiscovery();
  // These are the remaining tools with a visible tab bar. Fullscreen tools use their own Back controls.
  for (const { id, label } of entries) {
    if (['lounge', 'downloads', 'token-summary', 'mind-map', 'mailbox'].includes(id)) continue;
    await openEntry(label);
    await find(zh['client.discovery.back']);
    await tap(accounts);
    assert.equal((await find(accounts)).selected, 'true');
    await tap(discover);
    await find(zh['client.discovery.back']);
    assert.equal((await find(discover)).selected, 'true');
    await screenshot(`${mode}-${id}-resumed`);
    await tap(discover);
    await assertDiscovery();
    console.log(`PASS ${mode} resume and reselect ${id}`);
  }
  passed.push({ mode, tabs: true });
  console.log(`PASS ${mode} Discover tab switching, reselect and nested Back`);
}

async function verifyEntry(entry, methods, mode) {
  for (const method of methods) {
    await assertDiscovery();
    await openEntry(entry.label);
    // No direct route mutation: all entries are opened from the production Discover list.
    const visible = await nodes();
    assert.ok(!visible.some(node => matches(node, zh['client.discovery.twoFactor']))
      || entry.id === 'totp', `${entry.id} must open its page`);
    if (entry.id === 'mailbox') await find(zh['client.mail.emptyTitle']);
    if (method === methods[0]) await screenshot(`${mode}-${entry.id}-open`);
    await systemBack(method);
    await assertDiscovery();
    await screenshot(`${mode}-${entry.id}-after-${method}`);
    passed.push({ page: entry.id, method, mode });
    await writeFile(path.join(output, 'progress.json'), JSON.stringify({ serial, passed }, null, 2));
    console.log(`PASS ${mode} ${entry.id} ${method}`);
  }
}

async function verifyPreservedBackBehavior() {
  await tap(zh['client.discovery.ssh']);
  await tap(zh['client.ssh.createAction']);
  await find(zh['client.ssh.createTitle']);
  await tap(zh['client.ssh.name']);
  await delay(500);
  assert.ok((await adb('shell', 'dumpsys', 'input_method')).includes('mInputShown=true'));
  await systemBack('key');
  await find(zh['client.ssh.createTitle']);
  assert.ok(!(await adb('shell', 'dumpsys', 'input_method')).includes('mInputShown=true'));
  await screenshot('extra-keyboard-dismissed-editor-retained');
  await systemBack('right');
  await find(zh['client.ssh.createAction']);
  await screenshot('extra-modal-dismissed-ssh-retained');
  await systemBack('right');
  await assertDiscovery();
  await tap(zh['client.configLabels.browser']);
  await find('访问地址');
  // Browser right-edge Forward must remain distinct from app Back even on an empty home page.
  await systemBack('right');
  await find('访问地址');
  await screenshot('extra-browser-forward-retained');
  await systemBack('left');
  await assertDiscovery();
  await tap(zh['client.app.chat']);
  await systemBack('right');
  const windows = await adb('shell', 'dumpsys', 'window');
  assert.ok(!windows.split('\n').some(line => line.includes('mCurrentFocus=') && line.includes(app)),
    'Back at the root still delegates to Android');
  assert.ok(await adb('shell', 'pidof', app), 'Root Back backgrounds the live app');
  await launch();
  await verifyEntry(entries.find(entry => entry.id === 'ssh'), ['right'], 'extra-resumed');
  passed.push({ keyboard: true, modal: true, browserDirection: true, rootBack: true, resume: true });
  console.log('PASS keyboard, nested modal, browser directions, root Back and resumed activity');
}

const clicks = [];
async function verifyDiscoveryClicks(mode) {
  assert.equal(clicks.length, 0, 'visiting Discover should not count a click');
  const labels = entries.map(entry => entry.label);
  const visible = (await nodes()).map(node => node.text).filter(text => labels.includes(text));
  assert.deepEqual(visible.slice(0, 4), labels.slice(0, 4));
  await screenshot(`${mode}-list`);
  const expected = { method: 'POST', authenticated: true, body: { card: 'totp', platform: 'android' } };
  for (const count of [1, 2]) {
    await openEntry(zh['client.discovery.twoFactor']);
    await find(zh['client.discovery.back']);
    await screenshot(`${mode}-totp-${count}`);
    if (count === 1) await tap(zh['client.discovery.back']);
    else await systemBack('key');
    await assertDiscovery();
    assert.deepEqual(clicks, Array(count).fill(expected));
  }
  await screenshot(`${mode}-returned`);
  passed.push({ mode, clicks: clicks.splice(0) });
  console.log(`PASS ${mode} Discover clicks with 204 and 404 responses and both Back actions`);
}

let theme = 'light';
const server = createServer((request, response) => {
  const url = new URL(request.url, `http://127.0.0.1:${port}`);
  if (clicksOnly && url.pathname === '/api/v1/discovery/clicks') {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const authenticated = request.headers.authorization === 'Bearer fixture-access';
      clicks.push({ method: request.method, authenticated, body: JSON.parse(body) });
      response.writeHead(clicks.length === 1 ? 204 : 404);
      response.end();
    });
    return;
  }
  const routes = {
    '/fixture/config': { theme }, '/sync/accounts/summary': { accounts: [] },
    '/api/v1/notes': { entries: [] },
    '/api/v1/boards': { entries: [] },
    '/api/v1/workbooks': { entries: [] },
    '/api/v1/mind-maps': { files: tabsOnly ? [sampleMap] : [] },
    '/api/v1/mind-maps/main': { ...sampleMap, document: { id: 'root', topic: sampleTopic },
      conflict: false, replicas: {} },
    '/devices': { devices: [] }, '/devices/providers': { providers: [] },
    '/auth/me': { id: 'discovery', email: 'discovery@example.test', role: 'user' },
    '/sync/ssh-profiles': [], '/sync/totp': { entries: [], tombstones: [], modifiedAt: '2026-01-01T00:00:00Z' },
    '/api/mailbox/providers': { providers: ['qq'] }, '/api/mailbox/accounts': { accounts: [] },
  };
  response.writeHead(url.pathname in routes ? 200 : 503, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(routes[url.pathname] ?? { message: 'Fixture service unavailable' }));
});
await mkdir(output, { recursive: true });
await prepareHierarchy({ adb, output });
await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
const originalGestures = await adb('shell', 'settings', 'get', 'global', 'force_fsg_nav_bar');
const miui = originalGestures !== 'null';
const originalOverlay = miui ? undefined : (await adb('shell', 'cmd', 'overlay', 'list')).split(/\r?\n/)
  .find(line => line.startsWith('[x] ' + AOSP_NAVIGATION_OVERLAY + 'gestural'))?.slice(4);
const setOverlay = name => adb('shell', 'cmd', 'overlay', 'enable-exclusive', '--category', name);
async function launch() {
  await adb('shell', 'am', 'force-stop', app);
  await adb('shell', 'am', 'start', '-W', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
  await tap(zh['client.discovery.title']);
  await assertDiscovery();
}
try {
  await adb('reverse', `tcp:${port}`, `tcp:${port}`);
  await adb('shell', 'pm', 'grant', app, 'android.permission.POST_NOTIFICATIONS');
  if (exerciseGestures) assert.ok(miui ? originalGestures === '1' : originalOverlay, 'Enable system gesture navigation.');
  const modes = extrasOnly || buttonsOnly ? [] : [{ theme: 'light', scale: '1.0' }, { theme: 'dark', scale: '1.3' }];
  for (const mode of modes) {
    theme = mode.theme;
    await adb('shell', 'settings', 'put', 'system', 'font_scale', mode.scale);
    await launch();
    if (clicksOnly) {
      await verifyDiscoveryClicks(`${theme}-${mode.scale}`);
      continue;
    }
    if (tabsOnly) {
      await verifyDiscoveryTabs(`${theme}-${mode.scale}`);
      continue;
    }
    for (const entry of entries) await verifyEntry(entry, ['right', 'left', 'key'], `${theme}-${mode.scale}`);
  }
  if (extrasOnly) {
    await launch();
    await verifyPreservedBackBehavior();
  } else if (exerciseGestures) {
    theme = 'dark';
    await adb('shell', 'settings', 'put', 'system', 'font_scale', '1.3');
    if (miui) await adb('shell', 'settings', 'put', 'global', 'force_fsg_nav_bar', '0');
    else await setOverlay(AOSP_NAVIGATION_OVERLAY + 'threebutton');
    await delay(1500);
    assert.equal(miui ? await adb('shell', 'settings', 'get', 'global', 'force_fsg_nav_bar')
      : await adb('shell', 'settings', 'get', 'secure', 'navigation_mode'), '0');
    await launch();
    for (const entry of entries) await verifyEntry(entry, ['button'], 'dark-1.3-system-buttons');
  }
  const variant = tabsOnly ? 'tabs-' : extrasOnly ? 'extras-' : buttonsOnly ? 'buttons-' : '';
  const result = variant + 'result.json';
  await writeFile(path.join(output, result), JSON.stringify({ serial, passed }, null, 2));
} catch (error) {
  await screenshot('failure');
  throw error;
} finally {
  await adb('shell', 'settings', 'put', 'system', 'font_scale', originalScale);
  if (exerciseGestures && miui) await adb('shell', 'settings', 'put', 'global', 'force_fsg_nav_bar', originalGestures);
  else if (exerciseGestures && originalOverlay) await setOverlay(originalOverlay);
  await adb('shell', 'am', 'force-stop', app);
  await adb('reverse', '--remove', `tcp:${port}`);
  server.close();
}
