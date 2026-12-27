import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import zh from '@remoteai/i18n/catalogs/client/zh';
import { hierarchy, prepareHierarchy } from '../vendor/apps/desktop/e2e/android-hierarchy.mjs';

export function replicaDriver(kind, { serial, output, port, title }) {
  assert.ok(['notes', 'boards', 'workbooks', 'library', 'references'].includes(kind));
  assert.ok(serial && output && title && /^\d+$/.test(port));
  const app = 'com.codexswitch.mobile.' + (kind === 'workbooks' ? 'workbooksync' : kind) + 'test';
  const fixture = 'tcp:18427';
  const run = promisify(execFile);
  const options = { timeout: 30000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
  const label = key => zh['client.' + kind + '.' + key];
  const adb = async (...args) => {
    if (args[0] === 'shell') args.splice(1, 0, '-n');
    return (await run('adb', ['-s', serial, ...args], options)).stdout.trim();
  };

  async function focusedWindow() {
    const windows = await adb('shell', 'dumpsys', 'window');
    if (windows.includes('isKeyguardShowing=true')) return;
    const display = windows.match(/mTopFocusedDisplayId=(\d+)/)?.[1];
    if (display && display !== '0') return;
    // Background virtual displays can list their own foreground window before the phone's launcher.
    const displays = windows.split(/^\s*Display: mDisplayId=/m);
    const primary = displays.length === 1 ? windows : displays.slice(1).find(section => /^0\b/.test(section));
    return primary?.split('\n').find(line => line.includes('mCurrentFocus=') && !line.includes('mCurrentFocus=null'));
  }

  async function hasFocus(expected) {
    return !!(await focusedWindow())?.includes(expected + '/');
  }

  async function foreground(expected = app) {
    assert.ok(await hasFocus(expected), 'Stop interacting when the expected screen loses focus.');
  }

  async function screen(expected = app) {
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
        actionable: node.enabled === 'true' && node.clickable === 'true',
        type: node.class, bounds: node.bounds.match(/-?\d+/g).map(Number) };
    }).filter(node => node.package === expected);
  }

  async function find(name, partial = false, attempts = 10) {
    let items;
    for (let attempt = 0; attempt < attempts; attempt++) {
      items = await screen();
      const match = items.findLast(item => !item.type?.endsWith('ScrollView') && [item.text, item.label].some(text =>
        partial ? text?.includes(name) : text === name));
      if (match) return match;
      await delay(300);
    }
    console.error(items.map(row => [row.text?.slice(0, 45), row.label?.slice(0, 45), row.type, row.bounds]));
    throw new Error('Missing control ' + name);
  }

  async function input(...args) {
    await foreground();
    await adb('shell', 'input', ...args.map(String));
    await delay(420);
  }

  async function tap(name, partial = false) {
    const [l, t, r, b] = (await find(name, partial)).bounds;
    await input('tap', (l + r) >> 1, (t + b) >> 1);
  }

  async function capture(name) {
    await foreground();
    const args = ['-s', serial, 'exec-out', 'screencap', '-p'];
    const { stdout } = await run('adb', args, { ...options, encoding: 'buffer' });
    await writeFile(join(output, 'android-' + name + '.png'), stdout);
    console.log('Captured', name);
  }

  async function state(query) {
    const response = await fetch('http://127.0.0.1:' + port + '/fixture/state?' + query);
    assert.ok(response.ok);
    return response.json();
  }

  // The first layout can precede the safe-area update after Android changes the font scale.
  async function openDiscovery() {
    const name = zh['client.discovery.title'];
    let previous;
    for (let attempt = 0; attempt < 10; attempt++) {
      const tab = (await screen()).find(item => item.actionable
        && (item.label === name || item.label?.startsWith(name + ', ')));
      const [left, top, right, bottom] = tab?.bounds ?? [];
      if (right > left && bottom > top && previous === tab.bounds.join()) {
        await input('tap', (left + right) >> 1, (top + bottom) >> 1);
        return;
      }
      previous = tab?.bounds.join();
      await delay(300);
    }
    throw new Error('Discover tab did not settle');
  }

  async function start(theme, scale) {
    await state('theme=' + theme);
    await adb('shell', 'am', 'force-stop', app);
    if (await adb('shell', 'settings', 'get', 'system', 'font_scale') !== scale) {
      await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
    }
    await adb('shell', 'am', 'start', '-W', '-n', app + '/com.codexswitch.mobile.MainActivity');
    await delay(1500);
  }

  async function launch(theme, scale, section = kind) {
    const heading = zh['client.' + section + '.title'];
    await start(theme, scale);
    await openDiscovery();
    await find(heading);
    // Give any transient startup message time to clear the header before capturing Discover.
    if (kind !== 'notes') await delay(2500);
    await capture(theme + '-' + scale + '-discovery');
    await tap(heading);
    await find(title, kind !== 'notes');
  }

  async function dismissKeyboard() {
    if ((await adb('shell', 'dumpsys', 'input_method')).includes('mInputShown=true')) await input('keyevent', '4');
  }

  async function verify(exercise, target = 'device') {
    await mkdir(output, { recursive: true });
    assert.ok((await adb('shell', 'pm', 'path', app)).includes('package:'));
    const emulator = await adb('shell', 'getprop', 'ro.kernel.qemu') === '1';
    if (target === 'emulator') {
      assert.ok(emulator && serial.startsWith('emulator-') && kind === 'references');
      console.log('Supplementary emulator screenshots only. Physical verification is still required.');
    } else assert.ok(!emulator, 'Physical device required');
    assert.ok(!(await adb('reverse', '--list')).includes(fixture));
    const focus = await focusedWindow();
    assert.ok(focus && (/launcher/i.test(focus) || focus.includes(app + '/')), 'Device is being used by another app');
    await prepareHierarchy({ adb, output });
    const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
    await adb('reverse', fixture, 'tcp:' + port);
    try {
      await adb('shell', 'pm', 'grant', app, 'android.permission.POST_NOTIFICATIONS');
      await exercise();
    } catch (error) {
      await capture('failure').catch(() => {});
      throw error;
    } finally {
      await adb('shell', 'am', 'force-stop', app).catch(() => {});
      const reset = originalScale === 'null' ? ['delete', 'system', 'font_scale']
        : ['put', 'system', 'font_scale', originalScale];
      if (await adb('shell', 'settings', 'get', 'system', 'font_scale') !== originalScale) {
        await adb('shell', 'settings', ...reset);
      }
      await adb('reverse', '--remove', fixture);
      assert.equal(await adb('shell', 'settings', 'get', 'system', 'font_scale'), originalScale);
    }
  }

  return { app, label, adb, hasFocus, foreground, screen, find, input, tap, capture, state,
    launch, start, openDiscovery, dismissKeyboard, verify };
}
