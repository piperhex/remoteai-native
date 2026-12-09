export const providerLabels = {
  qq: 'client.mail.qq', netease163: 'client.mail.netease163', netease126: 'client.mail.netease126',
  icloud: 'client.mail.icloud', gmail: 'client.mail.gmail', outlook: 'client.mail.outlook',
} as const;
export type MailProvider = keyof typeof providerLabels;
export interface MailAccount { id: string; provider: MailProvider; email: string }
export interface MailFolder { id: string; name: string }
export interface MailSummary { id: string; subject: string; from: string; date: string; unread: boolean }
export interface MailMessage extends MailSummary {
  replyTo: string; body: string; truncated?: boolean; internetMessageId?: string;
}
export interface MailLocation { accountId: string; folderId: string; key: string }
export type LocatedMailSummary = MailSummary & MailLocation;
export type LocatedMailMessage = MailMessage & MailLocation;
export interface MailDraft { to: string; subject: string; body: string; inReplyTo?: string }
export function locateMail<T extends MailSummary>(item: T, accountId: string, folderId: string): T & MailLocation {
  return { ...item, accountId, folderId, key: JSON.stringify([accountId, folderId, item.id]) };
}
export type MailRequest = <T>(path: string, method: 'GET' | 'POST' | 'DELETE', body?: Record<string, string>) => Promise<T>;
export const isOAuthProvider = (provider: MailProvider) => provider === 'gmail' || provider === 'outlook';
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

export function createMailboxClient(request: MailRequest) {
  const base = '/api/mailbox';
  const account = (id: string) => base + '/accounts/' + encodeURIComponent(id);
  return {
    providers: async () => (await request<{ providers: string[] }>(base + '/providers', 'GET')).providers
      .filter((id): id is MailProvider => Object.prototype.hasOwnProperty.call(providerLabels, id)),
    accounts: async () => (await request<{ accounts: MailAccount[] }>(base + '/accounts', 'GET')).accounts,
    connect: (provider: MailProvider, email: string, authorizationCode: string) =>
      request<MailAccount>(base + '/accounts', 'POST', { provider, email, authorizationCode }),
    start: (provider: MailProvider, email: string) =>
      request<{ url: string; id: string }>(base + '/oauth/start', 'POST', { provider, email }),
    finish: (id: string, code: string) => request<MailAccount>(base + '/oauth/finish', 'POST', { id, code }),
    remove: (id: string) => request<void>(account(id), 'DELETE'),
    folders: async (id: string) => (await request<{ folders: MailFolder[] }>(account(id) + '/folders', 'GET')).folders,
    messages: (id: string, folder: string, before: string, order?: 'date') => request<{
      messages: MailSummary[]; next: string;
    }>(account(id) + '/messages?folder=' + encodeURIComponent(folder) + '&before=' + encodeURIComponent(before)
      + (order ? '&order=' + order : ''), 'GET'),
    message: (id: string, folder: string, uid: string) => request<MailMessage>(
      account(id) + '/messages/' + encodeURIComponent(uid) + '?folder=' + encodeURIComponent(folder), 'GET'),
    send: (id: string, draft: MailDraft) =>
      request<void>(account(id) + '/send', 'POST', { to: draft.to, subject: draft.subject, body: draft.body,
        ...(draft.inReplyTo ? { inReplyTo: draft.inReplyTo } : {}) }),
  };
}
export type MailboxClient = ReturnType<typeof createMailboxClient>;
