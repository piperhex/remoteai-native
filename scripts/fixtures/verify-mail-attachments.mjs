import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { reviewSubject } from './rich-mailbox.mjs';

export const fileLabels = { letter: '来信附件', queued: '已加入下载管理', draft: '仅发送附件', downloads: '已下载的邮箱附件' };
export const documentName = '设计评审纪要.pdf', uploadName = '交付清单.csv';
function reviewPdf() {
  const stream = 'BT /F1 18 Tf 48 760 Td (Quarterly design review) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream'];
  let text = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = text.length;
    text += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  const xref = text.length;
  text += 'xref\n0 6\n0000000000 65535 f \n' + offsets.join('');
  return Buffer.from(text + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
}
export const documentBytes = reviewPdf();
export const uploadBytes = Buffer.from('项目,状态\n移动端,待评审\n');
export const mailFiles = [{ id: '2', name: documentName, contentType: 'application/pdf', size: documentBytes.length },
  { id: '3', name: uploadName, contentType: 'text/csv' }];
const folderName = 'remoteai-mail-test-' + Date.now();
const deviceDir = '/sdcard/Download/' + folderName;
export async function prepareMailFile(adb, output) {
  const file = path.join(output, uploadName);
  await writeFile(file, uploadBytes);
  await adb('shell', 'mkdir', deviceDir);
  await adb('push', file, deviceDir + '/' + uploadName);
  await adb('shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d',
    'file://' + deviceDir + '/' + uploadName);
}
export async function removeMailFile(adb) {
  await adb('shell', 'rm', deviceDir + '/' + uploadName);
  await adb('shell', 'rmdir', deviceDir);
}
async function reveal(ui, text) {
  for (let i = 0; i < 7; i++) {
    if ((await ui.xml()).includes(text)) return;
    await ui.swipe();
  }
  await ui.find(text, { contains: true });
}
export async function pickMailFile(ui) {
  await reveal(ui, ui.mail('addAttachments')); await ui.tap(ui.mail('addAttachments'));
  await ui.tap('显示根目录', { picker: true });
  const downloads = (await ui.xml()).includes('text="下载内容"') ? '下载内容' : '下载';
  await ui.tap(downloads, { picker: true });
  await ui.tap(folderName, { picker: true }); await ui.tap(uploadName, { picker: true });
}
async function retryPartialFile(ui, fixture, title, download) {
  await ui.back(); await ui.find(ui.mail('compose')); await ui.back();
  await reveal(ui, title); await ui.tap(title, { contains: true });
  await ui.find(ui.mail('attachmentDownloadFailed'), { contains: true });
  assert.equal(fixture.file, undefined); assert.equal(fixture.fileRequests, 1);
  await ui.back(); await ui.tap(ui.mail('title'));
  await ui.tap(reviewSubject + ',', { contains: true, button: true });
  await reveal(ui, download); await ui.tap(download, { contains: true });
}
export async function verifyMailAttachments(ui, fixture, title, retry = false) {
  await ui.tap(reviewSubject + ',', { contains: true, button: true });
  const download = ui.mail('downloadAttachment').replace('{name}', documentName);
  await reveal(ui, download); await ui.snap('letter'); await ui.tap(download, { contains: true });
  await ui.find(ui.mail('attachmentQueued'), { contains: true }); await ui.snap('queued');
  if (retry) await retryPartialFile(ui, fixture, title, download);
  for (let i = 0; i < 50 && !fixture.file; i++) await delay(150);
  assert.equal(fixture.file?.name, documentName); assert.equal(fixture.file.data, documentBytes.toString('base64'));
  assert.match(fixture.file.owner, /discovery@example\.test/);
  assert.equal(fixture.fileRequests, retry ? 2 : 1);
  assert.match(fixture.file.longName, /^测试附件.+\.spreadsheet$/u);
  assert.ok(Buffer.byteLength(fixture.file.longName) <= 255);
  await reveal(ui, ui.mail('reply')); await ui.tap(ui.mail('reply'));
  await pickMailFile(ui); const remove = ui.mail('removeAttachment').replace('{name}', uploadName);
  await reveal(ui, remove); await ui.tap(remove); await pickMailFile(ui);
  await reveal(ui, ui.mail('send')); await ui.snap('draft'); await ui.tap(ui.mail('send')); await ui.find(ui.mail('sent'));
  assert.equal(fixture.sent.length, 1); const [sent] = fixture.sent;
  assert.equal(sent.body, ''); assert.equal(sent.attachments.length, 1);
  assert.equal(sent.attachments[0].name, uploadName); assert.equal(sent.attachments[0].dataBase64, uploadBytes.toString('base64'));
  await ui.back(); await reveal(ui, title); await ui.tap(title, { contains: true });
  await ui.find(documentName, { contains: true });
  await ui.snap('downloads');
}
