import assert from 'node:assert/strict';

const account = { id: 'one', provider: 'qq', email: 'mira@example.test' };
const me = { name: '江宁', email: account.email };
const team = [
  { name: '林海', email: 'lin@example.test' }, { name: '周雨晴', email: 'yuqing@example.test' },
  { name: '陈默', email: 'chen@example.test' }, { name: '设计团队', email: 'design@example.test' },
  { name: '许安', email: 'an@example.test' }, { name: '24860351', email: '24860351@example.test' },
];
const contact = { name: '', email: 'interaction.design-and-research@example.test' };
const subjects = ['周五设计评审安排', '新版首页的交互细节和移动端适配建议', '十二月用户访谈记录', '摄影展海报定稿',
  '下周的北京行程', '本月产品简报'];
const folders = ['INBOX', 'Drafts', 'Sent Messages', 'Deleted Messages'].map(id => ({ id, name: id }));
const body = '大家好，\n\n本周的设计评审定在周五下午三点，地点是三楼会议室。' +
  '我们会一起看新版首页和移动端的交互细节。\n\n请在周四下班前补充讨论要点，方便大家提前阅读。\n\n谢谢！';

export function participantMailbox(path, url) {
  if (path === '/unread') return { counts: {} };
  if (path === '/providers') return { providers: ['qq'], features: { search: true, messageRecipients: true } };
  if (path === '/accounts') return { accounts: [account] };
  if (path.endsWith('/folders')) return { folders };
  const sent = url.searchParams.get('folder') === 'Sent Messages';
  const rows = team.map((person, index) => {
    const peer = index === 1 ? contact : person;
    const sender = sent ? me : peer;
    const to = sent ? [peer] : [me];
    if (!index) to.push(team[1], team[2], team[3]);
    return {
      id: '1.' + (team.length - index), subject: subjects[index],
      from: sender.name ? sender.name + ' <' + sender.email + '>' : sender.email, to, cc: index ? [] : [team[4]],
      date: new Date(Date.UTC(2026, 11, 15 - index, 7, 30)).toISOString(), unread: !sent && index % 3 === 0,
    };
  });
  if (path.endsWith('/messages')) return { messages: rows, total: rows.length, next: '' };
  const row = rows.find(item => path.endsWith('/messages/' + item.id));
  assert.ok(row, 'Unexpected mailbox fixture request ' + path);
  return { ...row, body, replyTo: 'reply@example.test', unread: false };
}

export const participantLabels = {
  'inbox-list': '收件箱', 'inbox-reader': '收件箱读信', 'inbox-expanded': '收件箱展开地址',
  'sent-list': '已发送邮件', 'sent-reader': '已发送邮件读信', 'sent-expanded': '已发送邮件展开地址',
  'sent-single': '已发送邮件单个长地址',
};

export async function verifyParticipants({ tap, find, snap, mail, back }) {
  const first = { contains: true, button: true };
  const toggle = mail('moreAddresses').replace('{count}', '2');
  for (const sent of [false, true]) {
    const prefix = sent ? 'sent' : 'inbox';
    if (sent) {
      await tap([account.email, mail('folders'), mail('inbox')].join(', '));
      await tap(mail('folder.sent'));
    }
    const row = await find(subjects[0], first);
    const label = row['content-desc'];
    const from = label.indexOf(mail('from'));
    const to = label.indexOf(mail('to'));
    assert.ok(from >= 0 && to >= 0 && (sent ? to < from : from < to), label);
    assert.ok(label.includes(me.name) && label.includes(team[0].name), label);
    await snap(prefix + '-list');
    await tap(subjects[0], first);
    await find(toggle);
    for (const text of [me.email, team[0].email, team[4].email]) await find(text, { contains: true });
    await snap(prefix + '-reader');
    await tap(toggle);
    await find(team[3].email, { contains: true });
    await snap(prefix + '-expanded');
    await tap(mail('fewerAddresses'));
    await find(toggle);
    await back();
    await find(subjects[0], first);
    if (sent) {
      await tap(subjects[1], first);
      await find(contact.email, { contains: true });
      await snap('sent-single');
      await back();
      await find(subjects[1], first);
    }
  }
}
