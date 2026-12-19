import type { LocatedMailMessage, LocatedMailSummary, MailAccount, MailFeatures, MailFolder, MailProvider } from './client';
import { INBOX_FOLDER } from './combinedInbox';
import type { MailProviderMethods } from './providers';

const errors = [
  'client.mail.invalid', 'client.mail.authFailed', 'client.mail.unavailable', 'client.mail.notFound',
  'client.mail.changed', 'client.mail.limit', 'client.mail.sendFailed', 'client.mail.oauthFailed',
  'client.mail.attachmentTooLarge',
  'client.mail.expiredCode', 'client.mail.signIn', 'client.mail.accountLimit',
  'client.errorsCodexGui.useAServerAddressWithASecureConnection',
] as const;
export function mailError(error: unknown) {
  const key = error instanceof Error ? error.message : error;
  return errors.find(candidate => candidate === key) ?? 'client.mail.failed';
}
export function emptyView() {
  return {
    folders: [] as MailFolder[], folderId: '', messages: [] as LocatedMailSummary[], next: '',
    total: null as number | null, showingCached: false,
    message: null as LocatedMailMessage | null, partialAccountIds: [] as string[],
  };
}
export const inboxFolder = (folders: MailFolder[]) => folders.find(item =>
  item.id.toUpperCase() === INBOX_FOLDER || item.name.toUpperCase() === INBOX_FOLDER) ?? folders[0];
// From version 3 the service records the MIME selection version even for text-only mail.
const VERSIONED_PLAIN_MAIL = 3;
export function needsDetailRefresh(message: LocatedMailMessage, features: MailFeatures) {
  if (features.messageRecipients && message.to === undefined) return true;
  if (features.attachments && message.attachments === undefined) return true;
  if (!features.templateLayout) return false;
  const version = features.templateVersion ?? 1;
  if (message.html && !message.templateLayout) return true;
  return (Boolean(message.html) || version >= VERSIONED_PLAIN_MAIL) && (message.templateVersion ?? 1) < version;
}
export function initialState() {
  return {
    accounts: [] as MailAccount[], accountId: '', allInboxes: false, providers: [] as MailProvider[],
    catalogLoaded: false, providerMethods: {} as MailProviderMethods, ...emptyView(),
    query: '', features: { search: false, richText: false } as MailFeatures,
    busy: false, loadingMore: false, changingAccount: false, sending: false, openingKey: '',
    error: '' as '' | ReturnType<typeof mailError>, oauthPending: false, authorizationUrl: '',
  };
}
