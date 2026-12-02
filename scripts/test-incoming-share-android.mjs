import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = path.join(root, '.codex-tmp/incoming-share/screenshots');
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to the test device');
const app = 'com.codexswitch.mobile.incomingsharetest';
const component = app + '/com.codexswitch.incoming.ReceiveFilesActivity';
const exec = promisify(execFile);
const adb = async (...args) => (await exec('adb', ['-s', serial, ...args], { windowsHide: true,
  timeout: 30000, maxBuffer: 4 * 1024 * 1024 })).stdout.trim();
const run = Date.now().toString();
// Android refuses URI grants from root. Drop to the ordinary shell UID on rooted test phones.
const activityManager = await adb('shell', 'id', '-u') === '0' ? ['su', '2000', '/system/bin/am'] : ['am'];
const xml = '/sdcard/share-ui-' + run + '.xml';
const ownedPaths = [xml];
async function items() {
  await adb('shell', 'uiautomator', 'dump', xml);
  const tree = await adb('exec-out', 'cat', xml);
  return [...tree.matchAll(/<node\b([^>]*)>/g)].map(match =>
    Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(v => [v[1], v[2]])));
}
const match = (item, label) => item.text === label || item['content-desc'] === label;
async function find(label) {
  for (let i = 0; i < 5; i++) {
    const visible = await items();
    const target = visible.findLast(node => match(node, label));
    if (target) return target;
    await delay(250);
  }
  throw new Error('Missing ' + label);
}
async function tap(label) {
  const target = await find(label);
  assert.equal(target.package, app);
  const [l, t, r, b] = [...target.bounds.matchAll(/\d+/g)].map(v => Number(v[0]));
  await adb('shell', 'input', 'tap', String((l + r) >> 1), String((t + b) >> 1));
  await delay(400);
}
async function screenshot(name) {
  const { stdout } = await exec('adb', ['-s', serial, 'exec-out', 'screencap', '-p'],
    { encoding: 'buffer', windowsHide: true, maxBuffer: 10 * 1024 * 1024 });
  await writeFile(path.join(output, name + '.png'), stdout);
}
async function importSample(source, name) {
  const target = '/sdcard/Download/' + name;
  ownedPaths.push(target);
  await adb('push', source, target);
  await adb('shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', 'file://' + target);
  for (let i = 0; i < 10; i++) {
    const rows = await adb('shell', 'content', 'query', '--uri', 'content://media/external/file',
      '--projection', '_id:_display_name');
    const row = rows.split('\n').find(line => line.trimEnd().endsWith('_display_name=' + name));
    if (row) return 'content://media/external/file/' + row.match(/_id=(\d+)/)[1];
    await delay(300);
  }
  throw new Error('MediaStore did not index the sample');
}
async function share(uri, mime, action) {
  await adb('shell', ...activityManager, 'start', '-W', '-n', component, '-a', 'android.intent.action.' + action,
    '-t', mime, '-d', uri, '--grant-read-uri-permission',
    ...(action === 'SEND' ? ['--eu', 'android.intent.extra.STREAM', uri] : []));
  await find('Agent Hub');
}
await mkdir(output, { recursive: true });
const pdf = path.join(output, '../sample.pdf');
await writeFile(pdf, '%PDF-1.4\n% Remote AI incoming share fixture\n%%EOF\n');
const originalScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
try {
  await adb('shell', 'pm', 'clear', app);
  const fileName = 'Notes-' + run + '.pdf';
  const image = await importSample(path.join(root, 'scripts/fixtures/image-navigation-1.png'), 'Photo-' + run + '.png');
  const file = await importSample(pdf, fileName);
  await adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
  await adb('shell', 'wm', 'dismiss-keyguard');
  for (const scale of ['1.0', '1.3']) {
    await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
    await adb('shell', 'am', 'force-stop', app);
    await share(image, 'image/png', 'SEND');
    await screenshot('android-' + scale + '-destination');
    await tap('在线交流'); await find('群聊'); await find('小林');
    await screenshot('android-' + scale + '-image-recipients');
    await tap('群聊'); await find('发送');
    await screenshot('android-' + scale + '-group-confirm');
    await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await find('群聊');
    await tap('群聊'); await tap('发送'); await find('发现');
    await share(file, 'application/pdf', 'VIEW');
    await tap('在线交流'); await find('小林');
    assert.ok(!(await items()).some(node => match(node, '群聊')));
    await screenshot('android-' + scale + '-file-recipients');
    await tap('小林'); await find('发送');
    await screenshot('android-' + scale + '-direct-confirm');
    await tap('发送'); await find('发现');
    await share(file, 'application/pdf', 'SEND');
    await tap('Agent Hub'); await find('移除附件 ' + fileName);
    await share(image, 'image/png', 'SEND'); await tap('Agent Hub');
    await find('放大查看：照片 1'); await find('移除附件 ' + fileName);
    await screenshot('android-' + scale + '-agent-draft');
    await share(image, 'image/png', 'VIEW'); await tap('在线交流'); await find('群聊');
    await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await find('分享');
    await adb('shell', 'input', 'keyevent', 'KEYCODE_BACK');
    assert.ok(!(await items()).some(node => match(node, '群聊')));
  }
  console.log('PASS cold share, warm open, image group and document direct sends, Agent Hub import, back and cancel');
} finally {
  await adb('shell', 'settings', 'put', 'system', 'font_scale', originalScale);
  await adb('shell', 'am', 'force-stop', app);
  for (const name of ownedPaths) await adb('shell', 'rm', '-f', name);
}
