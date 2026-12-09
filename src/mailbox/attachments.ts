import * as Files from 'expo-file-system';
import * as Picker from 'expo-document-picker';
import type { AuthSession } from '../types';
import { isCurrentSession } from '../api/sessionStore';
import { downloadManager, downloadOwner } from '../downloads/manager';
import { mailAttachmentFilename } from '../../vendor/shared/mailbox/attachmentName';
import { canAttachMailFiles, MAIL_ATTACHMENT_LIMITS,
  type MailAttachment, type MailDraftAttachment } from '../../vendor/shared/mailbox/attachments';
import type { LocatedMailMessage } from '../../vendor/shared/mailbox/client';
import { mailboxOwner } from './localCache';
import { t } from '../i18n';

export interface MailFile { uri: string; name: string; contentType: string; size: number }
export function releaseMailFiles(files: readonly { uri: string }[]) {
  const prefix = Files.cacheDirectory && Files.cacheDirectory + 'DocumentPicker/';
  if (!prefix) return;
  for (const { uri } of files) {
    if (!uri.startsWith(prefix) || !/^[a-z\d-]+(?:\.[a-z\d]+)?$/i.test(uri.slice(prefix.length))) continue;
    void Files.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  }
}
export async function chooseMailFiles(previous: MailFile[]): Promise<MailFile[]> {
  const result = await Picker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
  if (result.canceled) return [];
  try {
    if (previous.length + result.assets.length > MAIL_ATTACHMENT_LIMITS.count) throw new RangeError('file-count');
    const files = await Promise.all(result.assets.map(async item => {
      const info = await Files.getInfoAsync(item.uri);
      if (!info.exists || info.isDirectory || !Number.isSafeInteger(info.size)) throw new Error('mail-file');
      return { uri: item.uri, name: item.name, size: info.size, contentType: item.mimeType || 'application/octet-stream' };
    }));
    if (!canAttachMailFiles([...previous, ...files])) throw new RangeError('file-size');
    return files;
  } catch (error) { releaseMailFiles(result.assets); throw error; }
}

export async function readMailFiles(files: MailFile[]): Promise<MailDraftAttachment[]> {
  const result: MailDraftAttachment[] = [];
  if (!canAttachMailFiles(files)) throw new RangeError('file-size');
  for (const file of files) {
    const info = await Files.getInfoAsync(file.uri);
    if (!info.exists || info.isDirectory || info.size !== file.size) throw new Error('mail-file-changed');
    const dataBase64 = await Files.readAsStringAsync(file.uri, { encoding: Files.EncodingType.Base64 });
    if (dataBase64.length !== Math.ceil(file.size / 3) * 4) throw new Error('mail-file-changed');
    result.push({ name: file.name, contentType: file.contentType, dataBase64 });
  }
  return result;
}

export async function downloadMailAttachment(session: AuthSession, message: LocatedMailMessage, file: MailAttachment) {
  if (!isCurrentSession(session) || !message.attachments?.some(item => item.id === file.id)
    || (file.size ?? 0) > MAIL_ATTACHMENT_LIMITS.downloadBytes) throw new Error('client.mail.attachmentDownloadFailed');
  const name = mailAttachmentFilename(file.name);
  await downloadManager.enqueueMail({ name, size: file.size ?? 0, mimeType: file.contentType,
    source: { owner: downloadOwner(session), deviceId: 'mailbox', deviceName: t('client.mail.title'), scope: 'computer', path: name },
    mail: { owner: mailboxOwner(session), accountId: message.accountId, folderId: message.folderId,
      messageId: message.id, partId: file.id } });
}
