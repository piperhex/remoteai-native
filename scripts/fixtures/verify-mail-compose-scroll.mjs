import assert from 'node:assert/strict';
import { pickMailFile, uploadName } from './verify-mail-attachments.mjs';

export async function verifyComposeScroll(ui, fixture, richText) {
  const { tap, type, find, mail, snap } = ui;
  await tap(mail('compose'));
  const send = () => find(mail('send'), { button: true });
  const attach = await find(mail('addAttachments'), { button: true });
  const sendButton = await send();
  assert.equal(sendButton.enabled, 'false');
  const bounds = node => node.bounds.match(/\d+/g).map(Number);
  assert.equal(bounds(attach)[1], bounds(sendButton)[1]);
  assert.ok(bounds(attach)[2] <= bounds(sendButton)[0]);
  await type(mail('to'), 'team@example.test');
  await type(mail('subject'), '周五评审安排');
  await snap('short');
  const body = ['大家好，', ...Array.from({ length: 36 }, (_, i) =>
    '第' + (i + 1) + '项：请在会前确认本周的设计稿。'), '以上是本次评审的全部内容。'].join('\n');
  await type(mail('body'), body);
  const bodyField = () => find('大家好', { contains: true, field: true });
  await tap('大家好', { contains: true, field: true });
  await snap('keyboard');
  if (richText) await ui.dismissKeyboard();
  const subject = await find('周五评审安排', { field: true });
  for (const direction of ['start', 'end']) {
    for (let i = 0; i < 7; i++) await ui.swipeEditor(bounds(await bodyField()), direction === 'start');
    assert.equal((await send()).bounds, sendButton.bounds);
    assert.equal((await find('周五评审安排', { field: true })).bounds, subject.bounds);
    await ui.dismissKeyboard();
    await snap(direction);
    if (!richText && direction === 'start') await tap('大家好', { contains: true, field: true });
  }
  assert.equal((await send()).enabled, 'true');
  await pickMailFile(ui);
  await tap(mail('send')); await find(mail('sent'));
  assert.equal(fixture.sent.length, 1);
  assert.equal(fixture.sent[0].body, body);
  assert.equal(fixture.sent[0].attachments[0].name, uploadName);
}
