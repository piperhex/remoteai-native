import assert from 'node:assert/strict';

export const mailAccounts = [
  { id: 'account-1', provider: 'qq', email: 'reader@example.test' },
  { id: 'account-2', provider: 'gmail', email: 'review@example.test' },
];
const names = ['林海', '设计团队', '客户成功', '沈秋', '安娜', '产品运营'];
const addresses = ['lin', 'design', 'customer', 'qiu', 'anna', 'product'];
const subjects = ['本周会议安排', '移动端收件箱的第二版设计', '周五回访记录：三个值得跟进的问题',
  '请确认十二月预算', '回复：周三的工作坊', '十二月产品简报'];
const delivery = Date.UTC(2026, 11, 9, 2, 5);
const batchSize = 12;
const perAccount = 24;
export const unifiedItems = mailAccounts.map((_, stream) => Array.from({ length: perAccount }, (_, index) => {
  const position = index * mailAccounts.length + stream;
  const sender = position % names.length;
  return { id: '1.' + (index + 1), subject: subjects[position] ?? '项目通知 ' + (position + 1),
    from: names[sender] + ' <' + addresses[sender] + '@example.test>', unread: true,
    date: new Date(delivery - position * 45 * 60_000).toISOString() };
}));

export function unifiedFixture() {
  const fixture = {
    empty: false, limit: perAccount, unavailable: '', sent: [], reads: [], requests: [], seen: new Set(),
  };
  function list(index, url) {
    const account = mailAccounts[index];
    if (url.searchParams.get('folder') !== 'INBOX') return { messages: [], next: '' };
    const ordered = url.searchParams.get('order') === 'date';
    const before = url.searchParams.get('before') || '';
    fixture.requests.push({ id: account.id, before, ordered });
    if (fixture.unavailable === 'all' || fixture.unavailable === account.id) return undefined;
    const offset = before ? Number(before) : 0;
    const all = fixture.empty ? [] : unifiedItems[index].slice(0, fixture.limit);
    const messages = all.slice(offset, offset + batchSize).map(item => ({
      ...item, unread: !fixture.seen.has(account.id + '/' + item.id),
    }));
    return { messages, next: offset + batchSize < all.length ? String(offset + batchSize) : '' };
  }
  function read(index, id) {
    const item = unifiedItems[index].find(candidate => candidate.id === id);
    assert.ok(item);
    fixture.reads.push([mailAccounts[index].id, id]);
    fixture.seen.add(mailAccounts[index].id + '/' + id);
    return { ...item, unread: false, body: subjects[index] + '\n\n' +
      ['周五下午三点见。请带上讨论清单，方便我们逐项确认。', '这次调整了收件箱的布局和操作入口，欢迎反馈。'][index],
      replyTo: addresses[index] + '@example.test',
      ...(index === 0 ? { internetMessageId: '<meeting@example.test>' } : {}) };
  }
  fixture.route = (pathname, url, data) => {
    if (pathname === '/accounts') return { accounts: mailAccounts };
    const [, id, action, uid] = /^\/accounts\/([^/]+)\/(folders|messages|send)(?:\/([\d.]+))?$/.exec(pathname) ?? [];
    const index = mailAccounts.findIndex(account => account.id === id);
    assert.ok(index >= 0, pathname);
    if (action === 'folders') return { folders: [{ id: 'INBOX', name: '收件箱' }, { id: 'Sent', name: '已发送' }] };
    if (action === 'send') { fixture.sent.push({ id, ...data }); return {}; }
    return uid ? read(index, uid) : list(index, url);
  };
  return fixture;
}
