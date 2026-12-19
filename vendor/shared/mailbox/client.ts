import { isOAuthProvider, mailProviderCatalog, type MailAuthMethod, type MailProvider } from './providers';
import type { MailServerSettings } from './servers';
import { InboxUnread } from './inboxUnread';
import type { MailAttachment, MailDraftAttachment } from './attachments';
import { expandPage, knownQuery, type IncrementalPage } from './incremental';
export type { MailAttachment, MailDraftAttachment } from './attachments';
export {
  mailCredentialGuides, isOAuthProvider, isValidGmailAppPassword, providerLabels, type MailAuthMethod,
  type MailProvider,
} from './providers';
export { DEFAULT_MAIL_SERVERS, formatMailServerPort, isValidMailServers, mailServerPorts,
  type MailServerSettings } from './servers';
export interface MailConnectionOptions { method?: MailAuthMethod; servers?: MailServerSettings }
export interface MailAccount { id: string; provider: MailProvider; email: string }
export interface MailRecipient { email: string; name: string }
export interface MailFolder { id: string; name: string; role?: string; total?: number }
export interface MailSummary {
  id: string; subject: string; from: string; date: string; unread: boolean; source?: string;
  /** Missing on older servers. An empty list means the envelope disclosed no To recipients. */
  to?: MailRecipient[]; cc?: MailRecipient[];
}
export interface MailMessage extends MailSummary {
  replyTo: string; body: string; html?: string; truncated?: boolean; internetMessageId?: string;
  attachments?: MailAttachment[]; templateLayout?: boolean; templateVersion?: number;
}
export interface MailLocation { accountId: string; folderId: string; key: string }
export type LocatedMailSummary = MailSummary & MailLocation;
export type LocatedMailMessage = MailMessage & MailLocation;
export type MailAttachmentDownload = (message: LocatedMailMessage, attachment: MailAttachment) => Promise<void>;
export interface MailDraft {
  to: string; subject: string; body: string; html?: string; inReplyTo?: string; attachments?: MailDraftAttachment[];
}
export interface MailPage { messages: MailSummary[]; next: string; total?: number; source?: string }
export interface MailFeatures {
  search: boolean; richText: boolean; attachments?: boolean; templateLayout?: boolean; templateVersion?: number;
  messagePreview?: boolean;
  incrementalList?: boolean;
  deferredFolderCounts?: boolean;
  markAllRead?: boolean;
  recipientHistory?: boolean;
  messageRecipients?: boolean;
}
interface PageOptions { order?: 'date'; query?: string; known?: MailSummary[] }
export function locateMail<T extends MailSummary>(item: T, accountId: string, folderId: string): T & MailLocation {
  const key = JSON.stringify([accountId, folderId, item.id]);
  if ('key' in item && item.key === key && 'accountId' in item && item.accountId === accountId &&
    'folderId' in item && item.folderId === folderId) return item as T & MailLocation;
  return { ...item, accountId, folderId, key };
}
export type MailRequest = <T>(path: string, method: 'GET' | 'POST' | 'DELETE',
  body?: Record<string, unknown>, signal?: AbortSignal) => Promise<T>;
export const replySubject = (subject: string) => /^re:\s*/i.test(subject) ? subject : 'Re: ' + subject;
export function requireSecureMailServer(baseUrl: string) {
  const url = new URL(baseUrl);
  const loopback = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
  if (url.username || url.password || (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))) {
    throw new Error('client.errorsCodexGui.useAServerAddressWithASecureConnection');
  }
}

export function authorizedProviderUrl(provider: MailProvider, value: string) {
  const url = new URL(value);
  const host = provider === 'gmail' ? 'accounts.google.com' : 'login.microsoftonline.com';
  if (!isOAuthProvider(provider) || url.origin !== 'https://' + host || url.username || url.password) {
    throw new Error('client.mail.failed');
  }
  return url.href;
}

export function createMailboxClient(request: MailRequest, loadUnread?: ConstructorParameters<typeof InboxUnread>[0]) {
  const base = '/api/mailbox';
  const account = (id: string) => base + '/accounts/' + encodeURIComponent(id);
  const detailPath = (id: string, folder: string, uid: string, suffix = '') =>
    account(id) + '/messages/' + encodeURIComponent(uid) + suffix + '?folder=' + encodeURIComponent(folder);
  return {
    inboxUnread: new InboxUnread(loadUnread ?? (() => request(base + '/unread', 'GET')),
      refreshSeconds => request(base + '/settings', 'POST', { refreshSeconds })),
    providers: async () => {
      const response = await request<Parameters<typeof mailProviderCatalog>[0] & { features?: Partial<MailFeatures> }>(
        base + '/providers', 'GET');
      return { ...mailProviderCatalog(response), features: {
        search: response.features?.search === true, richText: response.features?.richText === true,
        ...(response.features?.attachments === true && { attachments: true }),
        ...(response.features?.markAllRead === true && { markAllRead: true }),
        ...(response.features?.recipientHistory === true && { recipientHistory: true }),
        ...(response.features?.messageRecipients === true && { messageRecipients: true }),
        ...(response.features?.messagePreview === true && { messagePreview: true }),
        ...(response.features?.incrementalList === true && { incrementalList: true }),
        ...(response.features?.deferredFolderCounts === true && { deferredFolderCounts: true }),
        ...(Number.isSafeInteger(response.features?.templateVersion) && (response.features?.templateVersion ?? 0) > 0 &&
          { templateVersion: response.features?.templateVersion }),
        ...(response.features?.templateLayout === true && { templateLayout: true }),
      } };
    },
    searchRecipients: async (query: string) => (await request<{ recipients: MailRecipient[] }>(
      base + '/recipients/search', 'POST', { query })).recipients,
    accounts: async (includeOther = false) => (await request<{ accounts: MailAccount[] }>(
      base + '/accounts' + (includeOther ? '?include=other' : ''), 'GET')).accounts,
    connect: (provider: MailProvider, email: string, authorizationCode: string, options: MailConnectionOptions = {}) =>
      request<MailAccount>(base + '/accounts', 'POST', {
        provider, email, authorizationCode,
        ...(provider === 'gmail' && options.method === 'appPassword' && { authMethod: options.method }),
        ...(provider === 'other' && { authMethod: 'appPassword', servers: options.servers }),
      }),
    start: (provider: MailProvider, email: string) =>
      request<{ url: string; id: string }>(base + '/oauth/start', 'POST', { provider, email }),
    finish: (id: string, code: string) => request<MailAccount>(base + '/oauth/finish', 'POST', { id, code }),
    remove: (id: string) => request<void>(account(id), 'DELETE'),
    folders: async (id: string) => (await request<{ folders: MailFolder[] }>(account(id) + '/folders', 'GET')).folders,
    folderListing: (id: string) => request<{ folders: MailFolder[]; countsPending?: boolean }>(
      account(id) + '/folders?counts=quick', 'GET'),
    messages: (id: string, folder: string, before: string, options?: 'date' | PageOptions) => {
      const { order, query, known } = typeof options === 'string' ? { order: options } : options ?? {};
      const path = account(id) + '/messages?folder=' + encodeURIComponent(folder)
        + '&before=' + encodeURIComponent(before) + (order ? '&order=' + order : '')
        + (query ? '&q=' + encodeURIComponent(query) : '');
      const hint = known?.length && knownQuery(known);
      const url = hint && path.length + hint.length < 8192 ? path + hint : path;
      return request<IncrementalPage>(url, 'GET').then(page => expandPage(page, known ?? []));
    },
    message: (id: string, folder: string, uid: string) =>
      request<MailMessage>(detailPath(id, folder, uid), 'GET'),
    preview: (id: string, folder: string, uid: string, signal?: AbortSignal) => {
      const path = detailPath(id, folder, uid, '/preview');
      return signal ? request<MailMessage>(path, 'GET', undefined, signal) : request<MailMessage>(path, 'GET');
    },
    markAllRead: (id: string, observed?: string) => request<{ source: string; cursor: string }>(
      account(id) + '/read-all', 'POST', { clickedAt: new Date().toISOString(), observed }),
    markRead: (id: string, folder: string, uid: string) =>
      request<{ unread: boolean }>(detailPath(id, folder, uid, '/read'), 'POST', {}),
    send: (id: string, draft: MailDraft) =>
      request<void>(account(id) + '/send', 'POST', { to: draft.to, subject: draft.subject, body: draft.body,
        ...(draft.attachments?.length ? { attachments: draft.attachments } : {}),
        ...(draft.html ? { html: draft.html } : {}), ...(draft.inReplyTo ? { inReplyTo: draft.inReplyTo } : {}) }),
  };
}
type Client = ReturnType<typeof createMailboxClient>;
export type MailboxClient = Omit<Client, 'folderListing'> & Partial<Pick<Client, 'folderListing'>>;
