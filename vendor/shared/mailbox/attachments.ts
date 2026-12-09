export interface MailAttachment { id: string; name: string; contentType: string; size?: number }
export interface MailDraftAttachment { name: string; contentType: string; dataBase64: string }
const KIB = 1024;
const MIB = KIB * KIB;
export const MAIL_ATTACHMENT_LIMITS = { count: 10, sendBytes: 12 * MIB, downloadBytes: 25 * MIB } as const;
export function mailAttachmentPath(message: { accountId: string; folderId: string; id: string }, partId: string) {
  return '/api/mailbox/accounts/' + encodeURIComponent(message.accountId) + '/messages/' + encodeURIComponent(message.id)
    + '/attachments/' + encodeURIComponent(partId) + '?folder=' + encodeURIComponent(message.folderId);
}

export function canAttachMailFiles(items: readonly { size: number }[]) {
  return items.length <= MAIL_ATTACHMENT_LIMITS.count && items.every(item => Number.isSafeInteger(item.size) && item.size >= 0)
    && items.reduce((bytes, file) => bytes + file.size, 0) <= MAIL_ATTACHMENT_LIMITS.sendBytes;
}
export function formatMailAttachmentSize(bytes: number) {
  if (bytes < KIB) return bytes + ' B';
  const unit = bytes < MIB ? KIB : MIB;
  return Number((bytes / unit).toFixed(1)) + (unit === KIB ? ' KiB' : ' MiB');
}
function decodedSize(data: string) {
  if (data.length % 4) return -1;
  const padding = data.endsWith('==') ? 2 : Number(data.endsWith('='));
  return data.length / 4 * 3 - padding;
}
export function validDraftAttachments(files: MailDraftAttachment[]) {
  return canAttachMailFiles(files.map(file => ({ size: decodedSize(file.dataBase64) })));
}
