import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { mailAccounts, unifiedItems } from './unified-mailbox.mjs';

export const loadingLabels = {
  initial: '正在加载邮箱', loading: '正在加载邮件', inbox: '收件箱', last: '最后一封邮件',
  reader: '读信', return: '返回原位置', folder: '切回收件箱', partial: '另一账号仍在加载', combined: '合并完成',
};
function gate() {
  let release;
  const ready = new Promise(resolve => { release = resolve; });
  return { ready, release };
}

const count = 150;
const row = { contains: true, button: true };

async function checkFolderReturn({ tap, find, snap, mail }, last) {
  const folder = name => [mailAccounts[0].email, mail('folders'), mail(name)].join(', ');
  await tap(folder('inbox'));
  await tap(mail('folder.sent'), { contains: true });
  await find('发件记录 1', row);
  await tap(folder('folder.sent'));
  await tap(mail('inbox'), { contains: true });
  await find(last, row);
  await delay(700);
  assert.ok(!(await find(last, row))['content-desc'].includes(mail('unread')));
  await find(mail('noMore'));
  await snap('folder');
}

function messages(second) {
  return Array.from({ length: count }, (_, i) => {
    const item = unifiedItems[i % 2][Math.floor(i / 2) % 3];
    return { ...item, id: '1.' + (count - i), unread: i % 3 !== 1,
      subject: second ? '评审记录 ' + (i + 1) : i < 6 ? item.subject : '项目通知 ' + (i + 1),
      date: new Date(Date.UTC(2026, 11, 9, 2, 5 - i * 45 + (second ? 15 : 0))).toISOString() };
  });
}

export function loadingFixture() {
  const catalog = gate(), inbox = gate(), directory = gate(), counts = gate(), slow = gate();
  const gates = [catalog, inbox, directory, counts, slow];
  const cursors = [], previews = [];
  const folders = [{ id: 'INBOX', name: 'INBOX' }, { id: 'Sent', name: 'Sent', role: 'sent' }];
  const first = messages(false), second = messages(true);
  const sent = first.slice(0, 18).map((item, index) => ({ ...item, subject: '发件记录 ' + (index + 1) }));
  let quick = false, fallback = false;
  async function route(path, url) {
    if (path === '/unread') return { counts: {}, versions: {
      'account-1': '1.151.100.150', 'account-2': '1.151.100.150',
    } };
    if (path === '/providers') return { providers: ['qq', 'gmail'], features: {
      search: true, messagePreview: true, deferredFolderCounts: true,
    } };
    if (path === '/accounts') { await catalog.ready; return { accounts: mailAccounts }; }
    if (path.endsWith('/folders')) {
      if (url.searchParams.get('counts') === 'quick') {
        quick = true;
        await directory.ready;
        return { folders, countsPending: true };
      }
      fallback = true;
      await counts.ready;
      return { folders: folders.map((folder, index) => ({ ...folder, total: index ? 18 : count })) };
    }
    const items = url.searchParams.get('folder') === 'Sent' ? sent : path.includes('/account-2/') ? second : first;
    if (items === second) await slow.ready;
    if (path.endsWith('/messages')) {
      await inbox.ready;
      if (items === sent) return { messages: sent, total: sent.length, next: '' };
      const before = url.searchParams.get('before') || '';
      const start = before ? items.findIndex(item => item.id === before) + 1 : 0;
      if (!url.searchParams.has('order')) cursors.push(before);
      if (start) await delay(400);
      return { messages: items.slice(start, start + 30), total: count,
        next: start + 30 < count ? items[start + 29].id : '' };
    }
    const item = items.find(row => path.includes('/messages/' + row.id + '/') || path.endsWith('/' + row.id));
    assert.ok(item, 'Unexpected request ' + path);
    if (path.endsWith('/preview')) previews.push(path);
    else item.unread = false;
    if (path.endsWith('/read')) return { unread: false };
    return { ...item, replyTo: 'reader@example.test', body: '周五下午三点见。请带上讨论清单，方便我们逐项确认。' };
  }

  async function verify(ui) {
    const { tap, find, swipe, snap, back, mail, xml, syncing } = ui;
    await snap('initial');
    catalog.release();
    await find([mailAccounts[0].email, mail('accounts')].join(', '));
    await snap('loading');
    inbox.release();
    await find(first[0].subject, row);
    assert.ok(quick && !fallback);
    directory.release();
    for (let i = 0; i < 50 && (!fallback || previews.length < 6); i++) await delay(100);
    assert.ok(fallback);
    assert.equal(previews.length, 6);
    assert.deepEqual(cursors, ['']);
    counts.release();
    await snap('inbox');
    const last = first.at(-1).subject;
    for (let i = 0; i < 42; i++) {
      await swipe();
      if (cursors.length === 5 && (await xml()).includes(last)) break;
    }
    await delay(850);
    await swipe();
    await delay(650);
    const lastRow = await find(last, row);
    assert.ok(lastRow['content-desc'].includes(mail('unread')));
    assert.deepEqual(cursors, ['', '1.121', '1.91', '1.61', '1.31']);
    await snap('last');
    await tap(last, row);
    await find(mail('reply'));
    await snap('reader');
    await back();
    await find(mail('compose'));
    const restored = await find(last, row);
    assert.equal(restored.bounds, lastRow.bounds);
    assert.ok(!restored['content-desc'].includes(mail('unread')));
    await snap('return');
    // Repeat the transition because FlatList can initially report the last rows before measuring its spacer.
    for (let i = 0; i < 3; i++) {
      const start = cursors.length;
      await checkFolderReturn(ui, last);
      const pages = cursors.slice(start);
      assert.equal(pages[0], '');
      assert.equal(pages.length, 2, 'Check only the first page and the restored end of the inbox');
      assert.ok(first.slice(-30).some(item => item.id === pages[1]), 'Recheck near the visible rows');
    }
    await ui.openAccounts();
    await tap(mail('allAccounts'));
    const initial = await find(first[0].subject, row);
    assert.ok(initial['content-desc'].includes(mailAccounts[0].email));
    await find(syncing);
    assert.ok(!(await xml()).includes(second[0].subject));
    await snap('partial');
    slow.release();
    await find(second[0].subject, row);
    await snap('combined');
  }
  return { route, verify, release: () => gates.forEach(gate => gate.release()) };
}
