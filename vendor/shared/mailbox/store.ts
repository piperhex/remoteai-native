import {
  authorizedProviderUrl, isOAuthProvider, type MailAccount, type MailboxClient, type MailFolder,
  type MailMessage, type MailProvider, type MailSummary,
} from './client';

const errors = [
  'client.mail.invalid', 'client.mail.authFailed', 'client.mail.unavailable', 'client.mail.notFound',
  'client.mail.changed', 'client.mail.limit', 'client.mail.sendFailed', 'client.mail.oauthFailed',
  'client.mail.expiredCode', 'client.mail.signIn', 'client.mail.accountLimit',
  'client.errorsCodexGui.useAServerAddressWithASecureConnection',
] as const;
export function mailError(error: unknown) {
  const key = error instanceof Error ? error.message : error;
  return errors.find(candidate => candidate === key) ?? 'client.mail.failed';
}
function emptyView() {
  return {
    folders: [] as MailFolder[], folderId: '', messages: [] as MailSummary[], next: '', message: null as MailMessage | null,
  };
}
function initialState() {
  return {
    accounts: [] as MailAccount[], accountId: '', providers: [] as MailProvider[], ...emptyView(),
    busy: false, error: '' as '' | ReturnType<typeof mailError>, oauthPending: false, authorizationUrl: '',
  };
}

export class MailboxStore {
  private state = initialState();
  private epoch = 0;
  private authorizationId = '';
  private listeners = new Set<() => void>();
  constructor(private client: MailboxClient, private openUrl: (url: string) => Promise<void>) {}
  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private update(patch: Partial<typeof this.state>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(listener => listener());
  }
  private async run(work: (epoch: number) => Promise<boolean>) {
    if (this.state.busy) return false;
    const epoch = ++this.epoch;
    this.update({ busy: true, error: '' });
    try { return await work(epoch) && epoch === this.epoch; }
    catch (error) { if (epoch === this.epoch) this.update({ error: mailError(error) }); return false; }
    finally { if (epoch === this.epoch) this.update({ busy: false }); }
  }
  dispose = () => {
    ++this.epoch;
    this.authorizationId = '';
    this.state = initialState();
  };
  clearError = () => this.update({ error: '' });
  private async listMessages(epoch: number, accountId: string, folderId: string, before = '') {
    if (!folderId || epoch !== this.epoch) return;
    const page = await this.client.messages(accountId, folderId, before);
    if (epoch === this.epoch) this.update({
      messages: before ? [...this.state.messages, ...page.messages] : page.messages, next: page.next || '',
    });
  }
  private async loadAccount(epoch: number, id: string, previousFolder = '') {
    if (epoch !== this.epoch) return;
    this.update({ ...emptyView(), accountId: id });
    if (!id) return;
    const folders = await this.client.folders(id);
    if (epoch !== this.epoch) return;
    const folder = folders.find(item => item.id === previousFolder)
      ?? folders.find(item => item.id.toUpperCase() === 'INBOX' || item.name.toUpperCase() === 'INBOX') ?? folders[0];
    const folderId = folder?.id ?? '';
    this.update({ folders, folderId });
    await this.listMessages(epoch, id, folderId);
  }
  private async reloadAccounts(epoch: number, preferred?: string) {
    const accounts = await this.client.accounts();
    if (epoch !== this.epoch) return;
    const id = accounts.find(item => item.id === (preferred || this.state.accountId))?.id ?? accounts[0]?.id ?? '';
    this.update({ accounts });
    await this.loadAccount(epoch, id, id === this.state.accountId ? this.state.folderId : '');
  }
  refresh = () => this.run(async epoch => {
    const providers = await this.client.providers();
    if (epoch !== this.epoch) return false;
    this.update({ providers });
    await this.reloadAccounts(epoch);
    return true;
  });
  selectAccount = (id: string) => this.run(async epoch => { await this.loadAccount(epoch, id); return true; });
  selectFolder = (id: string) => this.run(async epoch => {
    this.update({ folderId: id, message: null, messages: [], next: '' });
    await this.listMessages(epoch, this.state.accountId, id);
    return true;
  });
  more = () => this.run(async epoch => {
    if (this.state.next) await this.listMessages(epoch, this.state.accountId, this.state.folderId, this.state.next);
    return true;
  });
  openMessage = (id: string) => this.run(async epoch => {
    const message = await this.client.message(this.state.accountId, this.state.folderId, id);
    if (epoch === this.epoch) this.update({
      message, messages: this.state.messages.map(row => row.id === id ? { ...row, unread: message.unread } : row),
    });
    return true;
  });
  closeMessage = () => this.update({ message: null });
  cancelOAuth = () => {
    this.authorizationId = '';
    this.update({ oauthPending: false, authorizationUrl: '' });
  };
  private async accountChanged(epoch: number, id?: string) {
    if (epoch !== this.epoch) return false;
    // Linking/removal has already succeeded. A failed inbox refresh must not cause a repeated mutation.
    try { await this.reloadAccounts(epoch, id); }
    catch (error) { if (epoch === this.epoch) this.update({ error: mailError(error) }); }
    return true;
  }
  connect = (provider: MailProvider, email: string, code: string) => this.run(async epoch => {
    if (isOAuthProvider(provider)) {
      const grant = await this.client.start(provider, email.trim());
      if (epoch !== this.epoch) return false;
      const authorizationUrl = authorizedProviderUrl(provider, grant.url);
      this.authorizationId = grant.id;
      this.update({ oauthPending: true, authorizationUrl });
      await this.openUrl(authorizationUrl);
      return false;
    }
    const account = await this.client.connect(provider, email.trim(), code.trim());
    return this.accountChanged(epoch, account.id);
  });
  finishOAuth = (code: string) => this.run(async epoch => {
    if (!this.authorizationId) return false;
    const account = await this.client.finish(this.authorizationId, code.trim());
    if (epoch !== this.epoch) return false;
    this.cancelOAuth();
    return this.accountChanged(epoch, account.id);
  });
  disconnect = () => this.run(async epoch => {
    const id = this.state.accountId;
    await this.client.remove(id);
    if (epoch !== this.epoch) return false;
    this.update({ accounts: this.state.accounts.filter(account => account.id !== id), accountId: '', ...emptyView() });
    return this.accountChanged(epoch);
  });
  send = (to: string, subject: string, body: string, inReplyTo?: string) => this.run(async () => {
    await this.client.send(this.state.accountId, { to: to.trim(), subject, body, inReplyTo });
    return true;
  });
}
