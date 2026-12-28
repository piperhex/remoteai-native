import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

// Install the isolated APK built with -I scripts/download-preview.init.gradle before this check.
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial && process.argv[2], 'Set ANDROID_SERIAL and supply a sample PDF.');
const pdf = await readFile(process.argv[2]);
assert.ok(pdf.toString('ascii', 0, 5) === '%PDF-');
const output = path.resolve(process.argv[3] ?? '.codex-tmp/download-preview');
const app = 'com.codexswitch.mobile.downloadpreviewtest';
const port = 18439;
const address = 'tcp:' + port;
const run = promisify(execFile);
const adb = async (...args) => (await run('adb', ['-s', serial, ...args],
  { timeout: 45_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true })).stdout.trim();
const shell = (...args) => adb('shell', ...args);
const layout = '/data/local/tmp/remoteai-download-preview.xml';
const screen = '/data/local/tmp/remoteai-download-preview.png';
let holdDownload = false;
const server = createServer((request, response) => {
  if (request.url === '/file?part=1%2B2&part=3') {
    const data = Buffer.alloc(1024 * 1024, 7);
    response.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': data.length });
    if (holdDownload) response.write(data.subarray(0, data.length / 2));
    else response.end(data);
    return;
  }
  if (request.url === '/report' || request.url === '/Report.pdf') {
    response.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': pdf.length,
      'Content-Disposition': request.url === '/Report.pdf' ? 'inline' : 'attachment; filename="Report.pdf"' });
    response.end(pdf);
    return;
  }
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>PDF</title><style>a{display:block;padding:24px;font:18px sans-serif}</style>
    <a href="/report">HTTP PDF</a><a href="/Report.pdf">Inline PDF</a>
    <a download="Report.pdf" href="data:application/pdf;base64,${pdf.toString('base64')}">PDF</a>`);
});

async function nodes() {
  for (let attempt = 0; attempt < 4; attempt++) {
    const result = await shell('uiautomator', 'dump', layout).catch(error => {
      // Some devices kill the inspector as the WebView changes. Retry the read, never a tap.
      if (error.code === 137 && attempt < 3) return '';
      throw error;
    });
    if (result.includes('dumped to: ' + layout)) {
      const xml = await shell('cat', layout);
      assert.ok(xml.includes('package="' + app + '"'), 'Fixture is no longer foreground');
      return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
        [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(field => [field[1], field[2]])));
    }
    await delay(400);
  }
  throw new Error('Could not read the current Android accessibility tree');
}

async function find(label) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const entries = await nodes();
    const found = entries.findLast(item => item['content-desc'] === label || item.text === label);
    if (found) return found;
    await delay(350);
  }
  throw new Error('Missing fixture action ' + label);
}

async function tap(label) {
  const entry = await find(label);
  console.log('Tap', label, entry.bounds);
  const [left, top, right, bottom] = entry.bounds.match(/\d+/g).map(Number);
  const x = String((left + right) >> 1);
  const y = String((top + bottom) >> 1);
  await shell('input', 'swipe', x, y, x, y, '80');
  await delay(400);
}
async function back() {
  await shell('input', 'keyevent', '4');
  await delay(450);
}
async function screenshot(name) {
  await shell('screencap', '-p', screen);
  await adb('pull', screen, path.join(output, name + '.png'));
}

async function launch() {
  await shell('am', 'start', '-W', '-S', '-n', app + '/com.codexswitch.mobile.MainActivity');
  await delay(2200);
}

async function setup(scale, theme) {
  await shell('pm', 'clear', app);
  await shell('settings', 'put', 'system', 'font_scale', scale);
  await delay(1000);
  await launch();
  await tap(theme);
  return 'android-' + (theme === '深色' ? 'dark' : 'light') + '-' + scale;
}

async function verifyLink(scale, theme) {
  const prefix = await setup(scale, theme);
  holdDownload = true;
  await tap('下载示例');
  await find('暂停');
  await find('复制链接');
  await screenshot(prefix + '-active');
  await tap('暂停');
  await find('已暂停');
  await screenshot(prefix + '-paused');
  await tap('复制链接');
  await screenshot(prefix + '-paused-copied');
  await find('已暂停');
  await back();
  await tap('核对链接');
  await find('链接一致');
  holdDownload = false;
  await tap('下载管理');
  await tap('继续下载');
  await find('已完成');
  await launch();
  await tap(theme);
  await tap('下载管理');
  await find('已完成');
  await screenshot(prefix + '-completed');
  await tap('复制链接');
  // Android's clipboard overlay can delay UIAutomator until the toast disappears.
  // Capture the feedback immediately, then check the actual clipboard from the fixture.
  await screenshot(prefix + '-copied');
  assert.ok(!(await nodes()).some(node => node.checked === 'true'));
  await back();
  await tap('核对链接');
  await find('链接一致');
  console.log('Clipboard and restored download passed', scale, theme);
}

async function verify(scale, theme, link) {
  const prefix = await setup(scale, theme);
  await tap('打开网页');
  await tap(link);
  await find('下载：Report.pdf');
  await screenshot(prefix + '-preview');
  await back();
  await tap('下载管理');
  await find('暂无下载');
  await back();
  await tap('打开网页');
  await tap(link);
  await tap('下载：Report.pdf');
  const saved = '已加入下载管理。';
  await find(saved);
  await screenshot(prefix + '-saved');
  await back();
  await tap('下载管理');
  await find('打开方式');
  assert.equal((await nodes()).filter(node => node.text === 'Report.pdf').length, 1);
  assert.equal((await nodes()).some(node => node['content-desc'] === '复制链接'), link !== 'PDF');
  await screenshot(prefix + '-pdf-download');
  await tap('打开方式');
  await find('默认应用');
  await find('在内置浏览器中打开');
  await screenshot(prefix + '-open');
  await back();
  await tap('打开');
  await find(saved);
  await screenshot(prefix + '-reopen');
  await back();
  await find('打开方式');
  console.log('Passed', scale, theme, link);
}

assert.match(await shell('pm', 'path', app), /package:/);
assert.ok(!(await adb('reverse', '--list')).includes(address), 'Fixture port in use');
await mkdir(output, { recursive: true });
const originalScale = await shell('settings', 'get', 'system', 'font_scale');
await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
try {
  await adb('reverse', '--no-rebind', address, address);
  try {
    await verifyLink('1.0', '浅色');
    await verifyLink('1.3', '深色');
    await verify('1.0', '浅色', 'PDF');
    await verify('1.3', '深色', 'HTTP PDF');
    await verify('1.3', '浅色', 'Inline PDF');
  } catch (error) {
    const windows = (await shell('dumpsys', 'window')).split('\n');
    if (windows.some(line => line.includes('mCurrentFocus') && line.includes(app))) {
      await screenshot('android-failure');
      await writeFile(path.join(output, 'android-failure.json'), JSON.stringify(await nodes(), null, 2));
    }
    throw error;
  } finally {
    await shell('settings', 'put', 'system', 'font_scale', originalScale);
    await adb('reverse', '--remove', address);
    await shell('am', 'force-stop', app);
    await shell('rm', '-f', layout, screen);
  }
} finally { server.closeAllConnections(); server.close(); }
