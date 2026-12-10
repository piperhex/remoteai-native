import assert from 'node:assert/strict';
import { reviewSubject } from './rich-mailbox.mjs';

export const richLabels = { inbox: '总数与收件箱', pagination: '滚动载入末页', search: '跨邮箱搜索',
  none: '空搜索结果', letter: '富文本来信', draft: '富文本回复', compose: '新建富文本邮件',
  markdown: '纯文本 Markdown 来信', 'markdown-browser': '纯文本来信中的网页',
  'html-browser': '富文本来信中的网页', 'mailto-browser': '邮件地址打开的草稿',
  cached: '离线收件箱', offlineLetter: '离线富文本来信' };
const contains = { contains: true };
const button = { button: true };
function count(controls, number) {
  return controls.mail('messageCount').replace(/\{\{?\s*count\s*\}?\}/, String(number));
}
async function pageToEnd(ui, fixture) {
  await ui.find(count(ui, 28)); await ui.snap('inbox');
  const last = '项目通知 28';
  for (let i = 0; i < 16; i++) {
    if ((await ui.xml()).includes(last)) break;
    await ui.swipe();
  }
  await ui.find(last, contains); await ui.snap('pagination');
  assert.deepEqual(fixture.requests.filter(call => call.id === 'account-1' && call.offset).map(call => call.offset),
    [9, 18, 27]);
}
async function readMarkdown(ui, fixture) {
  await ui.tap('项目通知 2,', { contains: true, button: true });
  await ui.find('今晚的观星安排');
  await ui.find('手电筒', contains);
  await ui.snap('markdown');
  const linkLabel = fixture.chart.split('?')[0];
  await reach(ui, linkLabel, contains);
  await ui.tap(linkLabel, contains);
  await ui.find('Observatory chart', contains);
  assert.ok(fixture.visits.includes(new URL(fixture.chart).pathname + new URL(fixture.chart).search));
  await ui.snap('markdown-browser');
  await ui.back(); await ui.find('今晚的观星安排');
  await ui.back();
}
async function search(ui, fixture) {
  await ui.type(ui.mail('search'), '旧稿'); await ui.tap(ui.mail('search'), button);
  await ui.find(count(ui, 1)); await ui.find('项目通知 28', contains);
  assert.deepEqual(fixture.requests.filter(call => call.query === '旧稿').map(call => call.offset), [0, 9]);
  await ui.tap(ui.mail('accounts')); await ui.tap(ui.mail('allAccounts'));
  await ui.type(ui.mail('search'), '评审'); await ui.tap(ui.mail('search'), button);
  await ui.find(count(ui, 2)); await ui.find(reviewSubject + '跟进', contains);
  assert.deepEqual(fixture.requests.filter(call => call.query === '评审').map(call => call.id).sort(),
    ['account-1', 'account-2']);
  await ui.snap('search');
}
async function reach(ui, label, opts) {
  for (let i = 0; i < 5; i++) {
    if ((await ui.xml()).includes(label)) return;
    await ui.swipe();
  }
  await ui.find(label, opts);
}
async function readAndReply(ui, fixture) {
  await ui.tap(reviewSubject + ',', { contains: true, button: true });
  await ui.find('评审纪要', contains); await ui.find('同步设计规范', contains); await ui.snap('letter');
  await ui.tap('查看评审资料', contains);
  await ui.find('Design review notes', contains);
  assert.ok(fixture.visits.includes('/review'));
  await ui.snap('html-browser');
  await ui.back(); await reach(ui, '联系设计组', contains); await ui.tap('联系设计组', contains);
  await ui.find('team+design@example.test'); await ui.find('Draft notes', contains);
  await ui.snap('mailto-browser'); await ui.back(); await ui.find('评审纪要', contains);
  assert.deepEqual(fixture.links, []);
  await reach(ui, ui.mail('reply')); await ui.tap(ui.mail('reply'));
  const text = '会议结论：确认首页布局，同步设计规范。';
  await ui.tap(ui.mail('body'));
  const phrase = await ui.enterWords('Design', 'review');
  await ui.type(phrase, text, true);
  await ui.tap(ui.mail('bold'), contains);
  await ui.dismissKeyboard();
  await reach(ui, ui.mail('send')); await ui.snap('draft'); await ui.tap(ui.mail('send'));
  await ui.find(ui.mail('sent')); const sent = fixture.sent.at(-1);
  assert.equal(sent?.body, text);
  assert.equal(sent.inReplyTo, '<review@example.test>');
  assert.match(sent.html, /<(?:strong|b)>会议结论：确认首页布局，同步设计规范。<\/(?:strong|b)>/);
}
async function composeRichMail(ui, fixture) {
  await ui.tap(ui.mail('compose'));
  await ui.type(ui.mail('to'), 'workshop@example.test');
  await ui.type(ui.mail('subject'), 'Workshop schedule');
  await ui.tap(ui.mail('body'));
  const placeholder = await ui.enterWords('Morning', 'session');
  const text = 'Meet at the observatory.';
  await ui.type(placeholder, text, true);
  await ui.tap(ui.mail('italic'), contains);
  await ui.dismissKeyboard();
  await reach(ui, ui.mail('send')); await ui.snap('compose'); await ui.tap(ui.mail('send'));
  await ui.find(ui.mail('sent'));
  const sent = fixture.sent.at(-1);
  assert.equal(sent.to, 'workshop@example.test');
  assert.equal(sent.body, text);
  assert.equal(sent.inReplyTo, undefined);
  assert.match(sent.html, /<(?:em|i)>Meet at the observatory\.<\/(?:em|i)>/);
}
export async function verifyRichMailbox(ui, fixture) {
  await readMarkdown(ui, fixture);
  await pageToEnd(ui, fixture); await search(ui, fixture); await readAndReply(ui, fixture);
  await composeRichMail(ui, fixture);
  await ui.type(ui.mail('search'), '空检索'); await ui.tap(ui.mail('search'), button);
  await ui.find(ui.mail('noSearchResults')); await ui.snap('none');
  await ui.tap(ui.mail('clearSearch')); await ui.find(count(ui, 56));
  assert.equal(fixture.sent.length, 2);
  const requests = fixture.detailRequests;
  let release;
  fixture.hold = new Promise(resolve => { release = resolve; });
  fixture.offline = true;
  try {
    await ui.restartMailbox();
    await ui.tap(reviewSubject + ',', { contains: true, button: true });
    await ui.find('评审纪要', contains); await ui.snap('offlineLetter'); await ui.back();
  } finally { fixture.hold = null; release(); }
  await ui.find(ui.mail('showingCached')); await ui.snap('cached');
  await ui.tap(reviewSubject + ',', { contains: true, button: true });
  await ui.find('评审纪要', contains); await ui.back();
  await ui.find(ui.mail('showingCached'));
  assert.equal(fixture.detailRequests, requests, 'Cached details must require no HTTP request.');
}
