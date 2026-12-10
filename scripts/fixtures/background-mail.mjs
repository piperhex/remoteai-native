import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

export function backgroundMailFixture() {
  let validity = 1;
  let sent = false;
  let checked = false;
  const subject = '周五设计评审';
  const preview = '请在下午三点前确认会议安排。';
  const sender = '设计团队';
  return {
    reset() { validity++; sent = false; checked = false; },
    inbox(rows) {
      if (!sent) return { messages: rows, next: '', total: rows.length };
      const newRow = { id: validity + '.2', subject, from: sender, date: new Date().toISOString(), unread: true };
      const previous = rows.map((row, index) => index === 0 ? { ...row, unread: false } : row);
      return { messages: [newRow, ...previous], next: '', total: previous.length + 1 };
    },
    route(url, mailbox) {
      const previous = JSON.parse(url.searchParams.get('after') || '{}')[mailbox];
      const id = validity + '.2';
      const messages = sent && previous === id ? [{ id, from: sender, subject, preview }] : [];
      if (messages.length) checked = true;
      return { counts: { [mailbox]: 2 }, updates: { [mailbox]: { cursor: validity + (sent ? '.3' : '.2'), messages } } };
    },
    async verify({ adb, app, tap, find, screenshot, prefix, mail }) {
      await adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
      sent = true;
      for (let i = 0; i < 55 && !checked; i++) await delay(1000);
      assert.ok(checked, 'The background service must check the mailbox while the activity is paused');
      for (let i = 0; i < 12; i++) {
        const dump = await adb('shell', 'dumpsys', 'notification', '--noredact');
        const notice = dump.split(/(?=\n\s+NotificationRecord\()/).find(record => {
          const first = record.trimStart().split('\n')[0];
          return first.includes('pkg=' + app + ' ') && first.includes('tag=mail-') && first.includes('channel=mail-arrivals');
        });
        if (notice?.includes(sender) && notice.includes(subject) && notice.includes(preview)) break;
        if (i === 11) {
          const headers = dump.split('\n').filter(line => line.includes('NotificationRecord(') && line.includes('pkg=' + app + ' '));
          throw new Error('Missing mail summary in system notification. Fixture records: ' + headers.join('\n'));
        }
        await delay(500);
      }
      await adb('shell', 'cmd', 'statusbar', 'expand-notifications');
      const title = await find(sender, { system: true, contains: true });
      const size = (await adb('shell', 'wm', 'size')).match(/(\d+)x(\d+)(?![\s\S]*\d+x\d+)/);
      const [, top, , bottom] = [...title.bounds.matchAll(/\d+/g)].map(match => Number(match[0]));
      await adb('shell', 'input', 'tap', String(Math.round(Number(size[1]) * 0.89)), String((top + bottom) >> 1));
      await find(preview, { system: true, contains: true });
      await screenshot(prefix + 'notification');
      await tap(sender, { system: true, contains: true });
      await find(mail('compose'));
      await find(subject, { contains: true });
      await screenshot(prefix + 'mailbox');
      console.log('PASS background mail notification, preview and mailbox tap', prefix);
    },
  };
}
