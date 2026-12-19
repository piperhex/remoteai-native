import type { MessageKey } from '@remoteai/i18n';
import { translateMessage } from '../localization/messages';
import type { Language } from '../localization/language';
import type { MailFolder, MailProvider } from './client';

const roleLabels = new Map<string, MessageKey>([
  ['inbox', 'client.mail.inbox'],
  ['all', 'client.mail.folder.all'],
  ['archive', 'client.mail.folder.archive'],
  ['drafts', 'client.mail.folder.drafts'],
  ['flagged', 'client.mail.folder.flagged'],
  ['important', 'client.mail.folder.important'],
  ['junk', 'client.mail.folder.junk'],
  ['sent', 'client.mail.folder.sent'],
  ['trash', 'client.mail.folder.trash'],
]);

// QQ also returns these top-level mailbox IDs without special-use attributes.
const qqFolders = new Map([
  ['Deleted Messages', 'trash'], ['Drafts', 'drafts'], ['Junk', 'junk'], ['Sent Messages', 'sent'],
]);

export function mailFolderRole(folder: MailFolder, provider?: MailProvider) {
  if (folder.id.toUpperCase() === 'INBOX') return 'inbox';
  return folder.role ?? (provider === 'qq' ? qqFolders.get(folder.id) : undefined);
}

export function mailFolderLabel(folder: MailFolder, provider: MailProvider | undefined, language: Language) {
  const role = mailFolderRole(folder, provider);
  const key = role && roleLabels.get(role);
  return key ? translateMessage(language, key) : folder.name;
}
