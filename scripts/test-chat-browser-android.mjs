import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { verifyBrowserNavigation } from './verify-browser-navigation-android.mjs';
import { verifyBrowserDownload } from './verify-browser-download-android.mjs';
import { verifyBrowserRefresh } from './verify-browser-refresh-android.mjs';
import { verifySourcePreview, waitForActivityFontScale } from './verify-source-preview-android.mjs';

const run = promisify(execFile);
const serial = process.env.ANDROID_SERIAL;
assert.ok(serial, 'Set ANDROID_SERIAL to the physical test device.');
const app = 'com.codexswitch.mobile.chatbrowsertest';
const annotationOnly = process.argv.includes('--annotation-only');
const imagesOnly = process.argv.includes('--images-only');
const navigationOnly = process.argv.includes('--navigation-only');
const downloadsOnly = process.argv.includes('--downloads-only');
const refreshOnly = process.argv.includes('--refresh-only');
const searchOnly = process.argv.includes('--search-only');
const output = fileURLToPath(new URL('../.codex-tmp/chat-browser/', import.meta.url));
const adb = async (command, ...args) => (await run('adb', ['-s', serial, command,
  ...(command === 'shell' ? ['-n'] : []), ...args], {
  timeout: 60_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
})).stdout.trim();
async function nodes() {
  let captured = false;
  for (let attempt = 0; attempt < 3 && !captured; attempt++) {
    try {
      const result = await adb('shell', 'uiautomator', 'dump', '/sdcard/chat-browser-layout.xml');
      captured = result.includes('dumped to:');
    } catch (error) {
      if (error.code !== 137 || attempt === 2) throw error;
    }
  }
  if (!captured) return [];
  const xml = await adb('shell', 'cat', '/sdcard/chat-browser-layout.xml');
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map(match => Object.fromEntries(
    [...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(attribute => [attribute[1], attribute[2]])));
}
async function find(label, index = 0) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const entries = await nodes();
    const labelled = entries.filter(node => node['content-desc'] === label);
    const interactive = labelled.filter(node => node.clickable === 'true');
    const matches = interactive.length ? interactive : labelled;
    const match = matches[index] ?? entries.filter(node => node.text === label)[index];
    if (match) return match;
    await delay(400);
  }
  await screenshot('failure');
  throw new Error(`Missing Android control: ${label}`);
}
async function tap(label, index = 0, hold = false) {
  const node = await find(label, index);
  const [left, top, right, bottom] = node.bounds.match(/\d+/g).map(Number);
  const x = String(Math.round((left + right) / 2)), y = String(Math.round((top + bottom) / 2));
  if (hold) await adb('shell', 'input', 'swipe', x, y, x, y, '850');
  else await adb('shell', 'input', 'tap', x, y);
  await delay(250);
}
async function screenshot(name) {
  await adb('shell', 'screencap', '-p', '/sdcard/chat-browser-screen.png');
  await adb('pull', '/sdcard/chat-browser-screen.png', path.join(output, `${name}.png`));
}
async function tapImageCanvas() {
  const size = await adb('shell', 'wm', 'size');
  const [width, height] = [...size.matchAll(/(\d+)x(\d+)/g)].at(-1).slice(1).map(Number);
  await adb('shell', 'input', 'tap', String(Math.round(width / 2)), String(Math.round(height / 2)));
  await delay(500);
}
async function verifyMarkdownImage(prefix) {
  await tap('聊天'); await tap('说明文档.md');
  await find('中文预览标题'); await find('放大查看：文档插图');
  await screenshot(`${prefix}-markdown`);
  await tap('放大查看：文档插图'); await find('查看原图');
  await screenshot(`${prefix}-markdown-image`);
  await tapImageCanvas(); await find('中文预览标题');
  await tap('原文'); await find('自动换行');
  await screenshot(`${prefix}-markdown-source`);
  await tap('预览'); await find('放大查看：文档插图');
}
async function verifyImageTaps(prefix) {
  await tap('放大查看：图片菜单');
  await find('查看原图');
  await tapImageCanvas();
  await find('放大查看：图片菜单');
  await tap('放大查看：图片菜单', 0, true);
  await tap('在内置浏览器中打开');
  await find('管理标签页（2）');
  await tapImageCanvas();
  await find('管理标签页（2）');
  await screenshot(`${prefix}-image-after-tap`);
  await tap('聊天'); await tap('图片预览.png');
  await find('管理标签页（3）');
  await tapImageCanvas();
  await find('管理标签页（3）');
  await screenshot(`${prefix}-image-file-after-tap`);
  console.log(`${prefix}: browser image taps retain both tabs; fullscreen image tap still dismisses.`);
}
const server = createServer((request, response) => {
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  const title = request.url === '/next' ? 'Second page' : request.url === '/' ? 'Mapped service' : 'Website preview';
  response.end(`<!doctype html><title>${title}</title>`
    + `<meta name="viewport" content="width=device-width,initial-scale=1"><h1>${title}</h1>`
    + '<a href="/next">Next page</a>'
    + (searchOnly || process.argv.includes('--selection-only') ? '<p>前文 <b id="phrase">交付时间已确认</b> 后文</p>'
      + '<button onclick="const r=document.createRange();r.selectNodeContents(phrase);'
      + 'getSelection().removeAllRanges();getSelection().addRange(r)">选中原文</button>' : '')
    + (request.url === '/next' ? '<p><label for="query">Search this page</label> <input id="query"></p>' : '')
    + '<button onclick="this.textContent=\'Changed page state\'">Change page state</button>');
});
await mkdir(output, { recursive: true });
await new Promise(resolve => server.listen(18408, '127.0.0.1', resolve));
const previousScale = await adb('shell', 'settings', 'get', 'system', 'font_scale');
try {
  await adb('reverse', 'tcp:18408', 'tcp:18408');
  for (const scale of ['1.0', '1.3']) {
    await adb('shell', 'settings', 'put', 'system', 'font_scale', scale);
    await adb('shell', 'am', 'force-stop', app);
    // Only fixture-owned state is reset, so each run starts with one blank tab.
    await adb('shell', 'pm', 'clear', app);
    await adb('shell', 'am', 'start', '-n', `${app}/com.codexswitch.mobile.MainActivity`);
    await find('页面预览.html');
    if (process.argv.includes('--source-preview-only')) await waitForActivityFontScale({ adb, app, scale });
    if (scale === '1.3') await tap('深色模式');
    const prefix = `android-${scale === '1.3' ? 'dark' : 'light'}-font${scale}`;
    if (process.argv.includes('--source-preview-only')) {
      await verifySourcePreview({ adb, find, tap, nodes, screenshot, prefix, app, scale }); continue;
    }
    if (searchOnly) {
      await tap('网页链接'); await find('Website preview');
      await tap('设置'); await tap('默认搜索引擎'); await tap('百度');
      await adb('shell', 'input', 'keyevent', '4');
      await tap('选中原文'); await tap('交付时间已确认', 0, true);
      const search = '用百度搜索“交付时间已确认”';
      await find(search); await screenshot(prefix + '-selection-search');
      await tap(search);
      // The result site can ask for location before the toolbar becomes accessible.
      let address;
      for (let attempt = 0; attempt < 8; attempt++) {
        const layout = await nodes();
        if (layout.some(node => node['content-desc'] === '管理标签页（3）')) {
          address = layout.find(node => node['content-desc'] === '访问地址')?.text;
          if (address) break;
        }
        if (layout.some(node => node.text === '位置信息') && layout.some(node => node.text === '取消')) {
          await tap('取消');
        }
      }
      assert.ok(address, 'Expected the search result in a third tab');
      const url = new URL(address);
      assert.equal(url.hostname, 'www.baidu.com'); assert.equal(url.searchParams.get('wd'), '交付时间已确认');
      console.log('PASS selection search', prefix);
      continue;
    }
    if (process.argv.includes('--selection-only')) {
      await tap('网页链接'); await find('Website preview');
      await tap('设置'); await find('引用网页');
      assert.ok(!(await nodes()).some(node => node['content-desc'] === '引用选中文本'));
      await adb('shell', 'input', 'keyevent', '4');
      for (const menu of ['content', 'settings', 'tab']) {
        await tap('选中原文');
        if (menu === 'content') await tap('交付时间已确认', 0, true);
        if (menu === 'settings') await tap('设置');
        if (menu === 'tab') { await tap('管理标签页（2）'); await tap('Website preview', 0, true); }
        await find('引用选中文本');
        const labels = ['引用选中文本', '引用网页', '截图并标注'];
        if (menu === 'content') labels.push('用谷歌搜索“交付时间已确认”');
        const items = (await nodes()).map(node => node['content-desc']).filter(label => labels.includes(label));
        assert.deepEqual(items, labels);
        await screenshot(prefix + '-selection-' + menu);
        await tap('引用选中文本');
        assert.equal((await find('Quoted page')).text, '交付时间已确认');
        if (menu === 'content') await screenshot(prefix + '-selection-draft');
        await tap('浏览器');
      }
      continue;
    }
    if (process.argv.includes('--reference-only')) {
      await tap('网页链接'); await find('Website preview'); await tap('Change page state');
      const view = (await nodes()).find(node => node.class === 'android.webkit.WebView');
      const [left, top, right, bottom] = view.bounds.match(/\d+/g).map(Number);
      const point = [String(Math.round((left + right) / 2)), String(Math.round((top + bottom) / 2))];
      await adb('shell', 'input', 'swipe', ...point, ...point, '850');
      await find('引用网页'); await find('截图并标注'); await screenshot(prefix + '-content-reference-menu');
      await tap('引用网页');
      assert.match((await find('Quoted page')).text, /Changed page state/);
      await screenshot(prefix + '-reference-draft');
      await tap('浏览器'); await tap('管理标签页（2）'); await tap('Website preview', 0, true);
      const actions = (await nodes()).map(node => node['content-desc']);
      const expected = ['关闭', '关闭其他标签页', '关闭右侧标签页', '引用网页', '截图并标注'];
      assert.deepEqual(actions.filter(label => expected.includes(label)), expected);
      await screenshot(prefix + '-tab-reference-menu'); await tap('引用网页');
      await find('Quoted page');
      await tap('浏览器'); await tap('新标签页'); await tap('管理标签页（3）');
      await tap('Website preview', 0, true); await tap('关闭右侧标签页');
      await tap('Website preview', 0, true); await tap('关闭其他标签页');
      await tap('Website preview'); await find('管理标签页（1）'); await find('Changed page state');
      await tap('新标签页'); await find('管理标签页（2）');
      await adb('shell', 'input', 'keycombination', '113', '51');
      await find('管理标签页（1）'); await find('Changed page state');
      continue;
    }
    if (annotationOnly) {
      await tap('网页链接'); await find('Website preview'); await tap('Change page state');
      await find('Changed page state'); await tap('设置'); await find('截图并标注');
      await screenshot(`${prefix}-annotation-menu`);
      await tap('截图并标注'); await find('图片标注画布'); await tap('取消');
      await find('Changed page state'); await tap('新标签页'); await tap('管理标签页（3）');
      await tap('Website preview', 0, true);
      const menuNodes = await nodes();
      const closeIndex = menuNodes.findIndex(node => node['content-desc'] === '关闭');
      const annotateIndex = menuNodes.findIndex(node => node['content-desc'] === '截图并标注');
      assert.ok(closeIndex >= 0 && annotateIndex > closeIndex);
      await screenshot(`${prefix}-tab-menu`);
      await tap('截图并标注');
      const canvas = await find('图片标注画布');
      const [left, top, right, bottom] = canvas.bounds.match(/\d+/g).map(Number);
      const point = ratio => [left + (right - left) * ratio, top + (bottom - top) * ratio].map(n => String(Math.round(n)));
      await adb('shell', 'input', 'swipe', ...point(0.25), ...point(0.65), '450');
      await screenshot(`${prefix}-annotation-editor`);
      await tap('完成'); await find('编辑照片 1'); await find('请查看我圈出的内容'); await screenshot(`${prefix}-annotation-draft`);
      assert.equal((await nodes()).filter(node => node['content-desc'] === '编辑照片 1').length, 1);
      continue;
    }
    if (refreshOnly) {
      await verifyBrowserRefresh({ adb, find, tap, nodes, screenshot, prefix }); continue;
    }
    if (downloadsOnly) {
      await verifyBrowserDownload({ adb, find, tap, nodes, screenshot, prefix }); continue;
    }
    if (imagesOnly) { await verifyImageTaps(prefix); await verifyMarkdownImage(prefix); continue; }
    if (navigationOnly) {
      await verifyBrowserNavigation({ adb, find, tap, nodes, screenshot, prefix }); continue;
    }
    await tap('页面预览.html'); await find('管理标签页（2）'); await find('验证交互');
    await tap('验证交互'); await find('点击成功'); await screenshot(`${prefix}-html`);
    await tap('聊天'); await tap('页面预览.html'); await find('管理标签页（3）'); await find('验证交互');
    await tap('管理标签页（3）'); await find('搜索标签页'); await screenshot(`${prefix}-duplicate-tabs`);
    await tap('页面预览.html', 0); await find('点击成功');
    await verifyMarkdownImage(prefix);
    await tap('聊天'); await tap('阅读文档.pdf'); await find('管理标签页（5）');
    await find('PDF 导航'); await screenshot(`${prefix}-pdf`);
    console.log(`${prefix}: retained HTML, Markdown and PDF passed.`);
    await tap('聊天'); await tap('下载文件.zip'); await find('管理标签页（6）');
    await find('下载后即可用相应的应用打开。'); await screenshot(`${prefix}-download`);
    await tap('聊天'); await tap('放大查看：图片菜单', 0, true);
    await find('在内置浏览器中打开'); await screenshot(`${prefix}-image-menu`);
    await tap('在内置浏览器中打开'); await find('管理标签页（7）');
    await screenshot(`${prefix}-image`);
    await tap('聊天'); await tap('网页链接'); await find('Website preview');
    await tap('聊天'); await tap('网页链接'); await find('管理标签页（9）'); await find('Website preview');
    await tap('管理标签页（9）'); await tap('搜索标签页');
    await adb('shell', 'input', 'text', 'Website'); await adb('shell', 'input', 'keyevent', '4');
    await tap('关闭 Website preview');
    await tap('返回网页'); await find('管理标签页（8）');
    console.log(`Android font ${scale}: duplicate previews, retention, PDF, images, downloads and web tabs passed.`);
  }
} finally {
  await adb('shell', 'settings', 'put', 'system', 'font_scale', previousScale);
  await adb('reverse', '--remove', 'tcp:18408');
  server.close();
}
