import assert from 'node:assert/strict';
import { mailAccounts, unifiedItems } from './unified-mailbox.mjs';

export const unifiedLabels = {
  single: '单个邮箱', accounts: '选择全部邮箱', folders: '选择文件夹', selected: '已选全部邮箱',
  inbox: '合并收件箱', read: '收件邮箱与正文',
  short: '短收件箱', reply: '从原邮箱回复',
  sender: '选择发件邮箱', compose: '更换发件邮箱后写信', more: '加载下一页', last: '混合列表末项',
  partial: '部分邮箱暂不可用', restored: '重试恢复', unavailable: '全部邮箱暂不可用', empty: '所有收件箱为空',
  switch: '切回单个邮箱',
};

const contains = { contains: true, button: true };
const first = unifiedItems[0][0];
const second = unifiedItems[1][0];
const allAccountsButton = mail => [mail('allAccounts'), mail('accounts')].join(', ');
const sourceText = (mail, email) => mail('sourceAccount').replace(/\{\{?\s*email\s*\}?\}/, email);

async function checkOrder(controls, items) {
  let previous = -1;
  for (const item of items) {
    const row = await controls.find(item.subject, contains);
    const top = Number(row.bounds.match(/^\[\d+,(\d+)/)[1]);
    assert.ok(top > previous, 'Expected mixed date order for ' + item.subject);
    previous = top;
  }
}

async function verifyReplies(ui, fixture) {
  for (const index of [1, 0]) {
    const account = mailAccounts[index];
    const item = unifiedItems[index][0];
    await ui.tap(item.subject, contains);
    await ui.find(sourceText(ui.mail, account.email));
    assert.deepEqual(fixture.reads.at(-1), [account.id, item.id]);
    if (index === 1) {
      await ui.snap('read'); await ui.back(); await ui.find(ui.mail('compose'));
      assert.ok((await ui.find(first.subject, contains))['content-desc'].includes(ui.mail('unread')));
      assert.ok(!(await ui.find(second.subject, contains))['content-desc'].includes(ui.mail('unread')));
      await ui.tap(item.subject, contains);
    }
    await ui.tap(ui.mail('reply')); await ui.find(account.email);
    assert.ok(!(await ui.xml()).includes(ui.mail('fromAccount') + ', '));
    const body = '已收到，谢谢确认。';
    await ui.type(ui.mail('body'), body);
    if (index === 1) await ui.snap('reply');
    await ui.swipe(); await ui.tap(ui.mail('send')); await ui.find(ui.mail('sent'));
    assert.deepEqual(fixture.sent.at(-1), { id: account.id, to: ['lin', 'design'][index] + '@example.test',
      subject: 'Re: ' + item.subject, body, ...(index === 0 ? { inReplyTo: '<meeting@example.test>' } : {}) });
    await ui.find(allAccountsButton(ui.mail));
  }
}

async function verifyCompose(ui, fixture) {
  const [firstAccount, nextAccount] = mailAccounts;
  await ui.tap(ui.mail('compose')); await ui.type(ui.mail('to'), 'team@example.test');
  await ui.type(ui.mail('subject'), '评审记录'); await ui.type(ui.mail('body'), '这是今天的评审记录。');
  await ui.tap(ui.mail('fromAccount') + ', ' + firstAccount.email);
  await ui.find(nextAccount.email); await ui.snap('sender'); await ui.tap(nextAccount.email);
  await ui.find(ui.mail('fromAccount') + ', ' + nextAccount.email); await ui.snap('compose');
  await ui.swipe(); await ui.tap(ui.mail('send')); await ui.find(ui.mail('sent'));
  assert.deepEqual(fixture.sent.at(-1), { id: nextAccount.id, to: 'team@example.test',
    subject: '评审记录', body: '这是今天的评审记录。' });
}

async function verifyPaging(ui) {
  for (let i = 0; i < 10; i++) await ui.swipe();
  await ui.snap('more');
  for (let i = 0; i < 10; i++) await ui.swipe();
  await checkOrder(ui, [unifiedItems[0][22], unifiedItems[1][22], unifiedItems[0][23], unifiedItems[1][23]]);
  await ui.snap('last');
}

async function verifyRecovery(ui, fixture) {
  fixture.unavailable = mailAccounts[1].id;
  await ui.tap(ui.mail('refresh')); await ui.find(ui.mail('partialInbox'));
  // Cached rows from the unavailable account remain in the combined inbox.
  for (let i = 0; i < 20 && !(await ui.xml()).includes(first.subject); i++) await ui.swipe(true);
  await ui.swipe(true);
  await ui.find(first.subject, contains); await ui.snap('partial');
  const cached = await ui.find(second.subject, contains);
  assert.ok(cached['content-desc'].includes(mailAccounts[1].email));
  fixture.unavailable = '';
  const healthyCalls = fixture.requests.filter(request => request.id === mailAccounts[0].id).length;
  const retryAt = fixture.requests.length;
  await ui.tap(ui.mail('retryInboxes')); await ui.find(second.subject, contains);
  assert.ok(fixture.requests.slice(retryAt).some(request => request.id === mailAccounts[1].id));
  assert.ok(!(await ui.xml()).includes(ui.mail('partialInbox')));
  assert.equal(fixture.requests.filter(request => request.id === mailAccounts[0].id).length, healthyCalls);
  await checkOrder(ui, [first, second]); await ui.snap('restored');
  fixture.unavailable = 'all';
  await ui.tap(ui.mail('refresh')); await ui.find(ui.mail('showingCached')); await ui.snap('unavailable');
  await checkOrder(ui, [first, second]);
  assert.ok(!(await ui.xml()).includes(ui.mail('allInboxesEmpty')));
  fixture.unavailable = '';
  fixture.empty = true;
  await ui.tap(ui.mail('retryInboxes')); await ui.find(ui.mail('allInboxesEmpty')); await ui.snap('empty');
  fixture.unavailable = 'all';
  await ui.tap(ui.mail('refresh')); await ui.find(ui.mail('unavailable'));
  assert.ok(!(await ui.xml()).includes(ui.mail('allInboxesEmpty')));
  fixture.unavailable = '';
  fixture.empty = false;
  await ui.openAccounts(); await ui.tap(mailAccounts[1].email);
  await ui.find(second.subject, contains); await ui.snap('switch');
  const singleRow = await ui.find(second.subject, contains);
  assert.ok(!singleRow['content-desc'].includes(mailAccounts[1].email));
}

async function verifyHeader({ mail, find, tap, snap }) {
  const address = [mailAccounts[0].email, mail('accounts')].join(', ');
  const folders = [mailAccounts[0].email, mail('folders'), mail('inbox')].join(', ');
  const left = await find(address, { button: true });
  const right = await find(folders, { button: true });
  const end = Number(left.bounds.match(/\]\[(\d+),/)[1]);
  assert.ok(end <= Number(right.bounds.match(/^\[(\d+),/)[1]));
  await tap(folders);
  await find(mail('inbox'));
  await snap('folders');
  await tap('已发送');
  await find(mail('empty'));
  await tap([mailAccounts[0].email, mail('folders'), '已发送'].join(', '));
  await tap(mail('inbox'));
  await find(first.subject, contains);
  await tap(address);
  await find(mail('allAccounts'));
  await find(mail('markAllRead'));
  await snap('accounts');
}

export async function verifyUnifiedMailbox(ui, fixture) {
  await ui.find(first.subject, contains); await ui.snap('single');
  const singleRow = await ui.find(first.subject, contains);
  assert.ok(!singleRow['content-desc'].includes(mailAccounts[0].email));
  await verifyHeader(ui);
  await ui.tap(ui.mail('allAccounts')); await ui.find(allAccountsButton(ui.mail));
  assert.ok(!(await ui.xml()).includes(', ' + ui.mail('folders') + ', '));
  await checkOrder(ui, [first, second, unifiedItems[0][1], unifiedItems[1][1]]);
  assert.ok((await ui.find(second.subject, contains))['content-desc'].includes(mailAccounts[1].email));
  await ui.snap('inbox'); await ui.openAccounts(); await ui.find(ui.mail('allAccounts'));
  assert.ok(!(await ui.xml()).includes(ui.mail('disconnect')));
  await ui.snap('selected'); await ui.tap(ui.mail('allAccounts'));
  const fullLimit = fixture.limit;
  fixture.limit = 2; await ui.tap(ui.mail('refresh')); await ui.find(second.subject, contains);
  await ui.snap('short'); assert.ok(!(await ui.xml()).includes(ui.mail('more')));
  fixture.limit = fullLimit; await ui.tap(ui.mail('refresh')); await ui.find(second.subject, contains);
  await verifyReplies(ui, fixture); await verifyCompose(ui, fixture);
  await verifyPaging(ui); await verifyRecovery(ui, fixture);
  assert.ok(fixture.requests.some(request => request.ordered && request.before));
}
