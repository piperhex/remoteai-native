import {
  authorizedProviderUrl, locateMail, type MailAccount, type MailboxClient, type MailDraft,
  type MailConnectionOptions, type MailFolder, type LocatedMailMessage, type LocatedMailSummary, type MailProvider,
} from './client';
import { CombinedInbox, INBOX_FOLDER } from './combinedInbox';
import {
  isValidGmailAppPassword, legacyMailMethod, normalizeGmailAppPassword, type MailAuthMethod, type MailProviderMethods,
} from './providers';
import { isValidMailServers } from './servers';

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
    folders: [] as MailFolder[], folderId: '', messages: [] as LocatedMailSummary[], next: '',
    message: null as LocatedMailMessage | null, partialAccountIds: [] as string[],
  };
}
function initialState() {
  return {
    accounts: [] as MailAccount[], accountId: '', allInboxes: false, providers: [] as MailProvider[],
    providerMethods: {} as MailProviderMethods, ...emptyView(),
    busy: false, error: '' as '' | ReturnType<typeof mailError>, oauthPending: false, authorizationUrl: '',
  };
}

export class MailboxStore {
  private state = initialState();
  private epoch = 0;
  private readerVersion = 0;
  private mutating = false;
  private catalogLoaded = false;
  private combined: CombinedInbox | null = null;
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
  private async run(work: (epoch: number) => Promise<boolean>, operation: 'read' | 'select' | 'mutation' = 'read') {
    if (this.state.busy && (this.mutating || operation !== 'select')) return false;
    const epoch = ++this.epoch;
    this.mutating = operation === 'mutation';
    this.update({ busy: true, error: '' });
    try { return await work(epoch) && epoch === this.epoch; }
    catch (error) { if (epoch === this.epoch) this.update({ error: mailError(error) }); return false; }
    finally {
      if (epoch === this.epoch) {
        this.mutating = false;
        this.update({ busy: false });
      }
    }
  }
  dispose = () => {
    ++this.epoch;
    this.combined = null;
    this.mutating = false;
    this.catalogLoaded = false;
    this.authorizationId = '';
    this.state = initialState();
  };
  clearError = () => this.update({ error: '' });
  private async listMessages(epoch: number, accountId: string, folderId: string, before = '') {
    if (!folderId || epoch !== this.epoch) return;
    const page = await this.client.messages(accountId, folderId, before);
    const rows = page.messages.map(item => locateMail(item, accountId, folderId));
    if (epoch === this.epoch) this.update({
      messages: before ? [...this.state.messages, ...rows] : rows, next: page.next || '',
    });
  }
  private async loadAccount(epoch: number, id: string, previousFolder = '') {
    if (epoch !== this.epoch) return;
    this.combined = null;
    this.update({ ...emptyView(), accountId: id, allInboxes: false });
    if (!id) return;
    const folders = await this.client.folders(id);
    if (epoch !== this.epoch) return;
    const folder = folders.find(item => item.id === previousFolder)
      ?? folders.find(item => item.id.toUpperCase() === 'INBOX' || item.name.toUpperCase() === 'INBOX') ?? folders[0];
    const folderId = folder?.id ?? '';
    this.update({ folders, folderId });
    await this.listMessages(epoch, id, folderId);
  }
  private async loadCombined(epoch: number) {
    const combined = this.combined;
    if (!combined) return;
    const page = await combined.load(() => epoch === this.epoch);
    if (epoch === this.epoch) this.update(page);
  }
  private async selectCombined(epoch: number, accounts: MailAccount[]) {
    this.combined = new CombinedInbox(accounts, this.client);
    this.update({ ...emptyView(), allInboxes: true, accountId: '', folderId: INBOX_FOLDER });
    await this.loadCombined(epoch);
  }
  private async reloadAccounts(epoch: number, preferred?: string) {
    const accounts = await this.client.accounts(Boolean(this.state.providerMethods.other?.length));
    if (epoch !== this.epoch) return;
    const id = accounts.find(item => item.id === (preferred || this.state.accountId))?.id ?? accounts[0]?.id ?? '';
    this.update({ accounts });
    if (!preferred && this.state.allInboxes && accounts.length > 1) return this.selectCombined(epoch, accounts);
    await this.loadAccount(epoch, id, id === this.state.accountId ? this.state.folderId : '');
  }
  refresh = () => this.run(async epoch => {
    const catalog = await this.client.providers();
    if (epoch !== this.epoch) return false;
    this.catalogLoaded = true;
    this.update(catalog);
    await this.reloadAccounts(epoch);
    return true;
  });
  selectAllInboxes = async () => {
    if (this.state.accounts.length < 2) return false;
    return this.run(async epoch => { await this.selectCombined(epoch, this.state.accounts); return true; }, 'select');
  };
  selectAccount = async (id: string) => {
    if (!this.state.accounts.some(account => account.id === id)) return false;
    return this.run(async epoch => { await this.loadAccount(epoch, id); return true; }, 'select');
  };
  selectFolder = async (id: string) => {
    if (this.state.allInboxes || !this.state.folders.some(folder => folder.id === id)) return false;
    return this.run(async epoch => {
      this.update({ folderId: id, message: null, messages: [], next: '' });
      await this.listMessages(epoch, this.state.accountId, id);
      return true;
    }, 'select');
  };
  more = () => this.run(async epoch => {
    if (!this.state.next) return true;
    if (this.combined) {
      this.combined.more();
      await this.loadCombined(epoch);
    } else await this.listMessages(epoch, this.state.accountId, this.state.folderId, this.state.next);
    return true;
  });
  retryInboxes = () => this.run(async epoch => {
    if (!this.combined || !this.state.partialAccountIds.length) return false;
    await this.combined.retry(() => epoch === this.epoch);
    if (epoch === this.epoch) await this.loadCombined(epoch);
    return true;
  });
  openMessage = (item: LocatedMailSummary | string) => this.run(async epoch => {
    const { accountId, folderId } = this.state;
    if (typeof item === 'string' && (!accountId || !folderId)) return false;
    const row = typeof item === 'string' ? { id: item, accountId, folderId }
      : this.state.messages.find(entry => entry.key === item.key);
    if (!row) return false;
    const version = this.readerVersion;
    const detail = await this.client.message(row.accountId, row.folderId, row.id);
    if (epoch !== this.epoch) return false;
    const message = locateMail(detail, row.accountId, row.folderId);
    this.combined?.setUnread(message, message.unread);
    const reading = version === this.readerVersion;
    this.update({ message: reading ? message : null, messages: this.state.messages.map(entry =>
      entry.key === message.key ? { ...entry, unread: message.unread } : entry) });
    return reading;
  });
  closeMessage = () => { this.readerVersion++; this.update({ message: null }); };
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
  private async startOAuth(epoch: number, provider: MailProvider, email: string) {
    const grant = await this.client.start(provider, email.trim());
    if (epoch !== this.epoch) return false;
    const authorizationUrl = authorizedProviderUrl(provider, grant.url);
    this.authorizationId = grant.id;
    this.update({ oauthPending: true, authorizationUrl });
    await this.openUrl(authorizationUrl);
    return false;
  }
  connect = (
    provider: MailProvider, email: string, code: string, options?: MailAuthMethod | MailConnectionOptions,
  ) => this.run(async epoch => {
    const { method, servers } = typeof options === 'string' ? { method: options, servers: undefined } : options ?? {};
    const available = this.state.providerMethods[provider];
    const selected = method ?? available?.[0] ?? legacyMailMethod(provider);
    if ((method || this.catalogLoaded) && !available?.includes(selected)) throw new Error('client.mail.unavailable');
    if (selected === 'oauth') return this.startOAuth(epoch, provider, email);
    if (!code.trim()) throw new Error('client.mail.invalid');
    if (provider === 'gmail' && !isValidGmailAppPassword(code)) throw new Error('client.mail.invalid');
    let credential = code.trim();
    if (provider === 'other') credential = code;
    if (provider === 'gmail') credential = normalizeGmailAppPassword(code);
    if (provider === 'other' && (!servers || !isValidMailServers(servers))) throw new Error('client.mail.invalid');
    const settings = servers && { ...servers, imapHost: servers.imapHost.trim(), smtpHost: servers.smtpHost.trim() };
    const account = await this.client.connect(provider, email.trim(), credential, { method: selected, servers: settings });
    return this.accountChanged(epoch, account.id);
  }, 'mutation');
  finishOAuth = (code: string) => this.run(async epoch => {
    if (!this.authorizationId) return false;
    const account = await this.client.finish(this.authorizationId, code.trim());
    if (epoch !== this.epoch) return false;
    this.cancelOAuth();
    return this.accountChanged(epoch, account.id);
  }, 'mutation');
  disconnect = (id = this.state.accountId) => this.run(async epoch => {
    if (!this.state.accounts.some(account => account.id === id)) return false;
    await this.client.remove(id);
    if (epoch !== this.epoch) return false;
    this.combined = null;
    const accounts = this.state.accounts.filter(account => account.id !== id);
    const accountId = id === this.state.accountId ? '' : this.state.accountId;
    this.update({ accounts, accountId, allInboxes: this.state.allInboxes && accounts.length > 1, ...emptyView() });
    return this.accountChanged(epoch);
  }, 'mutation');
  sendFrom = (accountId: string, draft: MailDraft) => this.run(async () => {
    if (!this.state.accounts.some(account => account.id === accountId)) throw new Error('client.mail.notFound');
    await this.client.send(accountId, { ...draft, to: draft.to.trim() });
    return true;
  }, 'mutation');
  send = (to: string, subject: string, body: string, inReplyTo?: string) =>
    this.sendFrom(this.state.accountId, { to, subject, body, inReplyTo });
}
