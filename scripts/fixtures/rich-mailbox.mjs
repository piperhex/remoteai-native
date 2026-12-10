import assert from 'node:assert/strict';
import { mailAccounts } from './unified-mailbox.mjs';

export const reviewSubject = '季度设计评审';
export const skyMap = 'https://example.test/charts?site=east&session=evening&view=wide';
export const skyBulletin = ['## 今晚的观星安排', '', '请在 **东侧平台** 集合，随身带好以下物品。', '',
  '- 手电筒', '- 记录本', '', '> 遇到阴天，活动改在展厅举行。', '', '观测星图', '<' + skyMap + '>'].join('\n');
const rich = '<h2>评审纪要</h2><p>本周五讨论<strong>设计方案</strong>和<em>交付时间</em>。</p>'
  + '<ul><li>确认首页布局</li><li>同步设计规范</li></ul><p><a href="https://example.test/review">查看评审资料</a></p>'
  + '<p><a href="mailto:team+design@example.test?subject=Design%20review&amp;body=Draft%20notes">联系设计组</a></p>';
const perAccount = 28;
const size = 9;
export function richFixture(attachments, linkOrigin = 'https://example.test') {
  const chart = skyMap.replace('https://example.test', linkOrigin);
  const state = { requests: [], sent: [], links: [], visits: [], chart, detailRequests: 0, hold: null, offline: false };
  const rows = mailAccounts.map((_, source) => Array.from({ length: perAccount }, (_, i) => ({
    id: '1.' + (i + 1), from: '林海 <lin@example.test>', unread: i % 4 === 0,
    date: new Date(Date.UTC(2026, 11, 9, 2, 5) - (2 * i + source) * 3_600_000).toISOString(),
    subject: i === source ? reviewSubject + (source ? '跟进' : '') : (source ? '归档邮件 ' : '项目通知 ') + (i + 1),
  })));
  state.route = (pathname, url, body) => {
    if (pathname === '/providers') return { providers: ['qq', 'gmail'],
      features: { richText: true, search: true, attachments: !!attachments } };
    if (pathname === '/accounts') return { accounts: mailAccounts };
    const [, id, action, uid] = /^\/accounts\/([^/]+)\/(folders|messages|send)(?:\/([\d.]+))?$/.exec(pathname) ?? [];
    const index = mailAccounts.findIndex(a => a.id === id);
    assert.ok(index >= 0);
    if (action === 'folders') return { folders: [{ id: 'INBOX', name: '收件箱' }] };
    if (action === 'send') { state.sent.push({ ...body, id }); return {}; }
    if (uid) {
      const item = rows[index].find(item => item.id === uid);
      assert.ok(item);
      if (state.templates) {
        const key = { '1.1': 'banner', '1.3': 'notice' }[uid] ?? 'card';
        return { ...item, body: '', html: state.templates[key], templateLayout: true, templateVersion: 2,
          unread: false, replyTo: 'guide@example.test' };
      }
      if (!attachments && index === 0 && uid === '1.2') {
        return { ...item, body: skyBulletin.replace(skyMap, chart), unread: false, replyTo: 'sky@example.test' };
      }
      return { ...item, html: rich.replace('https://example.test', linkOrigin), body: '评审纪要，确认首页布局。', replyTo: 'lin@example.test',
        internetMessageId: '<review@example.test>', unread: false,
        ...(attachments && { attachments }) };
    }
    const query = url.searchParams.get('q') ?? '';
    const offset = Number(url.searchParams.get('before') || '0');
    state.requests.push({ id, query, offset });
    if (query === '旧稿') {
      return offset ? { messages: [rows[index].at(-1)], total: 1, next: '' }
        : { messages: [], next: String(size) };
    }
    const matches = rows[index].filter(item => item.subject.includes(query));
    return { messages: matches.slice(offset, offset + size), total: matches.length,
      next: offset + size < matches.length ? String(offset + size) : '' };
  };
  return state;
}
