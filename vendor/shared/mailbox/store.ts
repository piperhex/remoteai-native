import {
  authorizedProviderUrl, locateMail, type MailAccount, type MailboxClient, type MailDraft,
  type MailConnectionOptions, type LocatedMailMessage, type LocatedMailSummary, type MailProvider,
} from './client';
import { CombinedInbox, INBOX_FOLDER } from './combinedInbox';
import { MailDetailPreloader } from './detailPreloader';
import { DirectoryError, MailboxDirectory, type DirectoryPolicy } from './directory';
import { FolderPages } from './folderPages';
import { knownPage } from './incremental';
import { cacheRequestTime, MailboxCache, type MailboxCacheStorage } from './cache';
import {
  isValidGmailAppPassword, legacyMailMethod, normalizeGmailAppPassword, type MailAuthMethod,
} from './providers';
import { isValidMailServers } from './servers';
import { validDraftAttachments } from './attachments';
import { emptyView, inboxFolder, initialState, mailError, needsDetailRefresh } from './storeState';
export { mailError } from './storeState';

type ReadOperation = 'read' | 'select' | 'more' | 'refresh';

export class MailboxStore {
  private state = initialState();
  private epoch = 0;
  private readerVersion = 0;
  private opening?: { key: string; epoch: number; promise: Promise<boolean> };
  private upgrading = new Map<string, number>();
  private session = 0;
  private catalogLoaded = false;
  private historyDeferred = false;
  private folderPages = new FolderPages();
  private combined: CombinedInbox | null = null;
  private cache: MailboxCache;
  private directory: MailboxDirectory;
  private fullPageEpoch?: number;
  private previews: MailDetailPreloader;
  private hydrated = false;
  private authorizationId = '';
  private authorizationVersion = 0;
  private listeners = new Set<() => void>();
  constructor(private client: MailboxClient, private openUrl: (url: string) => Promise<void>,
    storage?: MailboxCacheStorage, private preloadList = true) {
    this.cache = new MailboxCache(storage);
    this.directory = new MailboxDirectory(client, this.cache);
    this.previews = new MailDetailPreloader(client, this.cache);
  }
  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private update(patch: Partial<typeof this.state>) {
    this.state = { ...this.state, ...patch };
    if (this.preloadList && (patch.messages || patch.features)) {
      this.previews.setRows(this.state.features.messagePreview ? this.state.messages : []);
    }
    this.listeners.forEach(listener => listener());
  }
  private async run(work: (epoch: number) => Promise<boolean>, operation: ReadOperation = 'read') {
    if (this.state.busy && operation !== 'select') return false;
    const epoch = operation === 'select' ? ++this.epoch : this.epoch;
    if (operation === 'select' && this.opening) this.cancelOpen();
    this.update({ busy: true, loadingMore: operation === 'more', error: '' });
    try { return await this.readWithRecovery(epoch, work, operation === 'refresh') && epoch === this.epoch; }
    catch (error) { if (epoch === this.epoch) this.update({ error: mailError(error) }); return false; }
    finally {
      if (epoch === this.epoch) this.update({ busy: false, loadingMore: false });
    }
  }
  private async readWithRecovery(epoch: number, work: (epoch: number) => Promise<boolean>, readsDirectory: boolean) {
    if (!readsDirectory && this.catalogLoaded && !this.cache.directory()) {
      if (!await this.loadDirectory(epoch)) return false;
      if (this.state.accountId && !this.state.accounts.some(account => account.id === this.state.accountId)) {
        await this.loadSelected(epoch);
        return true;
      }
    }
    let restart = false;
    try {
      const result = await work(epoch);
      if (!result || epoch !== this.epoch || !this.state.partialAccountIds.length) return result;
    } catch (error) {
      if (epoch !== this.epoch || error instanceof DirectoryError) throw error;
      restart = mailError(error) === 'client.mail.changed';
    }
    const previous = this.state.accounts;
    if (!await this.loadDirectory(epoch, 'reload')) return false;
    const accounts = this.state.accounts;
    this.fullPageEpoch = epoch;
    try {
      if (restart || previous.length !== accounts.length || previous.some(a => !accounts.some(b => a.id === b.id))) {
        await this.loadSelected(epoch);
      } else if (this.combined && this.state.partialAccountIds.length) {
        await this.combined.retry(() => epoch === this.epoch);
        if (epoch === this.epoch) await this.loadCombined(epoch);
      } else return await work(epoch);
      return true;
    } finally {
      if (this.fullPageEpoch === epoch) this.fullPageEpoch = undefined;
    }
  }
  private async mutate(kind: 'sending' | 'changingAccount', work: (session: number) => Promise<boolean>) {
    if (this.state[kind]) return false;
    const session = this.session;
    this.update({ [kind]: true, error: '' });
    try { return await work(session) && session === this.session; }
    catch (error) { if (session === this.session) this.update({ error: mailError(error) }); return false; }
    finally { if (session === this.session) this.update({ [kind]: false }); }
  }
  dispose = () => {
    this.directory.invalidatePending();
    this.previews.setRows([]);
    ++this.epoch;
    ++this.readerVersion;
    this.combined = null;
    ++this.session;
    this.catalogLoaded = false;
    this.historyDeferred = false;
    this.hydrated = false;
    this.authorizationId = '';
    this.opening = undefined;
    this.state = initialState();
  };
  clearError = () => this.update({ error: '' });
  get needsHistoryRefresh() { return this.historyDeferred; }
  setListVisible(visible: boolean) {
    if (visible === this.preloadList) return;
    this.preloadList = visible;
    this.previews.setRows(visible && this.state.features.messagePreview ? this.state.messages : []);
  }
  private showScope(accountId: string, folderId: string, allInboxes = false) {
    const scope = { accountId, folderId, allInboxes, query: this.state.query };
    const cached = this.cache.view(scope);
    const same = this.state.allInboxes === allInboxes && this.state.accountId === accountId &&
      this.state.folderId === folderId && cached?.messages.some(row => row.key === this.state.message?.key);
    this.update({ ...emptyView(), ...scope, folders: this.cache.folders(accountId), message: same ? this.state.message : null,
      messages: cached?.messages ?? [], total: cached?.total ?? null, showingCached: !!cached });
  }
  private async hydrate(epoch: number) {
    if (this.hydrated) return;
    const saved = await this.cache.restore();
    if (epoch !== this.epoch) return;
    this.hydrated = true;
    const view = saved.selection ?? saved.views[0];
    this.update({ ...(saved.catalog ?? {}), accounts: saved.accounts, query: view?.query ?? '' });
    const accountId = view?.accountId ?? saved.accounts[0]?.id;
    if (accountId !== undefined) {
      const folder = view?.folderId || inboxFolder(this.cache.folders(accountId))?.id || '';
      this.showScope(accountId, folder, view?.allInboxes);
    }
  }
  private saveView(requested: number) {
    const head = this.state.allInboxes ? undefined : this.folderPages.head;
    const absent = this.cache.saveView({ ...this.state, head }, this.state.accounts, requested, this.historyDeferred);
    if (this.state.message && absent(this.state.message.key)) this.closeMessage();
  }
  private readPage: MailboxClient['messages'] = async (account, folder, before, options) => {
    const epoch = this.epoch;
    const incremental = this.state.features.incrementalList && this.fullPageEpoch !== this.epoch;
    const rows = incremental ? this.cache.view(this.state)?.messages : undefined;
    const known = rows && knownPage(rows, account, folder, before);
    const request = known?.length ? {
      ...(typeof options === 'string' ? { order: options } : options), known,
    } : options;
    const page = await this.client.messages(account, folder, before, request);
    if (epoch === this.epoch && this.cache.observeSource(account, page.source)) {
      this.showScope(this.state.accountId, this.state.folderId, this.state.allInboxes);
      throw Error('client.mail.changed');
    }
    return page;
  };
  private async listMessages(epoch: number, accountId: string, folderId: string, before = '') {
    const requested = cacheRequestTime();
    if (epoch !== this.epoch) return;
    if (!folderId) { this.historyDeferred = false; return; }
    const options = this.state.query ? { query: this.state.query } : undefined;
    const history = this.cache.view(this.state)?.history;
    const target = !before && this.state.showingCached ? Math.max(history?.depth ?? 0, this.state.messages.length) : 0;
    const tailRow = target && !options && this.state.features.incrementalList
      ? history?.tail ?? this.state.messages.at(-1) : undefined;
    const page = await this.folderPages.load({
      accountId, folderId, before, rows: this.state.messages, target, tail: tailRow,
      read: cursor => this.readPage(accountId, folderId, cursor, options),
      current: () => epoch === this.epoch, visible: () => this.preloadList,
      retained: (head, total) => this.historyDeferred || this.state.features.incrementalList
        ? undefined : this.cache.retainedTail(this.state, head, total),
    });
    if (!page || epoch !== this.epoch) return;
    this.historyDeferred = page.historyDeferred;
    this.update({ messages: this.cache.reconcile(page.messages, requested), next: page.next, total: page.total,
      showingCached: false });
    this.saveView(requested);
    const folders = this.cache.folders(accountId);
    if (folders !== this.state.folders) this.update({ folders });
  }
  private async loadAccount(epoch: number, id: string, previousFolder = '') {
    if (epoch !== this.epoch) return;
    this.combined = null;
    const previous = previousFolder || inboxFolder(this.cache.folders(id))?.id;
    this.showScope(id, previous ?? '');
    if (!id) { this.historyDeferred = false; return; }
    const folders = await this.client.folders(id);
    if (epoch !== this.epoch) return;
    this.cache.saveFolders(id, folders);
    const folder = folders.find(item => item.id === previousFolder) ?? inboxFolder(folders);
    const folderId = folder?.id ?? '';
    if (this.state.folderId !== folderId) this.showScope(id, folderId);
    this.update({ folders, folderId });
    await this.listMessages(epoch, id, folderId);
  }
  private async loadCombined(epoch: number) {
    const requested = cacheRequestTime();
    const combined = this.combined;
    if (!combined) return;
    const { historyDeferred, ...page } = await combined.load(() => epoch === this.epoch, () => this.preloadList);
    if (epoch !== this.epoch) return;
    if (page.partialAccountIds.length && this.state.showingCached) {
      const total = page.partialAccountIds.length === this.state.accounts.length ? this.state.total : null;
      this.update({ partialAccountIds: page.partialAccountIds, total, next: '' });
      return;
    }
    this.historyDeferred = historyDeferred;
    this.update({ ...page, messages: this.cache.reconcile(page.messages, requested), showingCached: false });
    if (!page.partialAccountIds.length) this.saveView(requested);
  }
  private async selectCombined(epoch: number, accounts: MailAccount[]) {
    this.showScope('', INBOX_FOLDER, true);
    const target = Math.max(this.cache.view(this.state)?.history?.depth ?? 0, this.state.messages.length);
    this.combined = new CombinedInbox(accounts, { messages: this.readPage }, this.state.query, target);
    await this.loadCombined(epoch);
  }
  private async loadSelected(epoch: number, preferred?: string) {
    const accounts = this.state.accounts;
    const id = accounts.find(item => item.id === (preferred || this.state.accountId))?.id ?? accounts[0]?.id ?? '';
    if (preferred && id) this.rememberAccount(id);
    if (!preferred && this.state.allInboxes && accounts.length > 1) return this.selectCombined(epoch, accounts);
    await this.loadAccount(epoch, id, id === this.state.accountId ? this.state.folderId : '');
  }
  private async loadDirectory(epoch: number, policy: DirectoryPolicy = 'cached') {
    const directory = await this.directory.read(() => epoch === this.epoch, policy);
    if (!directory || epoch !== this.epoch) return false;
    this.catalogLoaded = true;
    this.update(directory);
    const open = this.state.message;
    if (policy !== 'reload' && open && needsDetailRefresh(open, this.state.features)) void this.refreshDetail(open, epoch);
    if (!this.state.features.search) this.update({ query: '' });
    return true;
  }
  refresh = () => this.refreshFromDirectory('accounts');
  poll = () => this.refreshFromDirectory(this.catalogLoaded ? 'cached' : 'accounts');
  private refreshFromDirectory(policy: DirectoryPolicy) {
    return this.run(async epoch => {
      await this.hydrate(epoch);
      if (epoch !== this.epoch) return false;
      if (this.cache.view(this.state)) this.update({ showingCached: true });
      if (!await this.loadDirectory(epoch, policy)) return false;
      await this.loadSelected(epoch);
      return true;
    }, 'refresh');
  }
  refreshMessages = () => this.run(async epoch => {
    const { accounts, allInboxes, accountId, folderId } = this.state;
    if (allInboxes) await this.selectCombined(epoch, accounts);
    else if (folderId) {
      this.update({ showingCached: !!this.cache.view(this.state) });
      await this.listMessages(epoch, accountId, folderId);
    } else if (await this.loadDirectory(epoch)) await this.loadSelected(epoch);
    return true;
  }, 'select');
  selectAllInboxes = async () => {
    if (this.state.accounts.length < 2) return false;
    return this.run(async epoch => {
      this.update({ query: '' });
      this.cache.rememberSelection({ accountId: '', allInboxes: true, folderId: INBOX_FOLDER, query: '' });
      await this.selectCombined(epoch, this.state.accounts);
      return true;
    }, 'select');
  };
  private rememberAccount(accountId: string) {
    this.cache.rememberSelection({ accountId, allInboxes: false, folderId: '', query: '' });
  }
  selectAccount = async (id: string) => {
    if (!this.state.accounts.some(account => account.id === id)) return false;
    return this.run(async epoch => {
      this.update({ query: '' });
      this.rememberAccount(id);
      await this.loadAccount(epoch, id);
      return true;
    }, 'select');
  };
  selectFolder = async (id: string) => {
    if (this.state.allInboxes || !this.state.folders.some(folder => folder.id === id)) return false;
    return this.run(async epoch => {
      this.update({ query: '', message: null });
      this.cache.rememberSelection({ ...this.state, folderId: id });
      this.showScope(this.state.accountId, id);
      await this.listMessages(epoch, this.state.accountId, id);
      return true;
    }, 'select');
  };
  search = async (value: string) => {
    if (!this.state.features.search || !this.state.folderId) return false;
    return this.run(async epoch => {
      const query = value.trim();
      this.update({ query, message: null });
      this.cache.rememberSelection(this.state);
      if (this.state.allInboxes) await this.selectCombined(epoch, this.state.accounts);
      else {
        this.showScope(this.state.accountId, this.state.folderId);
        await this.listMessages(epoch, this.state.accountId, this.state.folderId);
      }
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
  }, 'more');
  retryInboxes = () => this.run(async epoch => {
    if (!this.combined || !this.state.partialAccountIds.length) return false;
    await this.combined.retry(() => epoch === this.epoch);
    if (epoch === this.epoch) await this.loadCombined(epoch);
    return true;
  });
  canOpenMessage = (row: LocatedMailSummary) => row.key !== this.state.openingKey;
  openMessage = async (item: LocatedMailSummary | string) => {
    const { accountId, folderId } = this.state;
    if (typeof item === 'string' && (!accountId || !folderId)) return false;
    const row = typeof item === 'string' ? this.state.messages.find(entry => entry.id === item)
      : this.state.messages.find(entry => entry.key === item.key);
    if (!row) return false;
    if (this.opening?.key === row.key && this.opening.epoch === this.epoch) return this.opening.promise;
    this.update({ openingKey: row.key, message: this.state.message?.key === row.key ? this.state.message : null,
      error: this.state.showingCached ? this.state.error : '' });
    const promise = this.readRow(row);
    const opening = { key: row.key, epoch: this.epoch, promise };
    this.opening = opening;
    try { return await promise; }
    finally { if (this.opening === opening) { this.opening = undefined; this.update({ openingKey: '' }); } }
  };
  private async readRow(row: LocatedMailSummary) {
    const version = ++this.readerVersion;
    const selection = this.epoch;
    if (this.state.features.messagePreview || this.cache.hasDetail(row.key) || this.cache.canReadDetails()) {
      const cached = await this.previews.open(row);
      if (version !== this.readerVersion || selection !== this.epoch ||
          !this.state.messages.some(entry => entry.key === row.key)) return false;
      if (cached) {
        this.update({ message: { ...cached, unread: row.unread } });
        if (!this.state.error && (row.unread || needsDetailRefresh(cached, this.state.features))) {
          void this.refreshDetail(row, selection, cached);
        }
        return true;
      }
    }
    const fetch = async (epoch: number) => {
      const detail = await this.fetchDetail(row, epoch);
      this.refreshUnreadAfterRead(row, detail.unread);
      if (epoch !== this.epoch || !this.state.messages.some(item => item.key === row.key)) return false;
      const message = locateMail(detail, row.accountId, row.folderId);
      this.cache.saveDetail(message);
      this.combined?.setUnread(message, message.unread);
      const reading = version === this.readerVersion;
      this.update({ message: reading ? message : this.state.message, messages: this.state.messages.map(entry =>
        entry.key === message.key ? { ...entry, unread: message.unread } : entry) });
      return reading;
    };
    try { return await fetch(selection); }
    catch (error) {
      if (selection === this.epoch && version === this.readerVersion) this.update({ error: mailError(error) });
      return false;
    }
  }
  private refreshUnreadAfterRead(row: LocatedMailSummary, unread: boolean) {
    if (row.unread && !unread && row.folderId.toUpperCase() === INBOX_FOLDER) this.client.inboxUnread.invalidate();
  }
  private async fetchDetail(row: LocatedMailSummary, epoch: number) {
    const fetch = () => this.client.message(row.accountId, row.folderId, row.id);
    try { return await fetch(); }
    catch (error) {
      if (epoch !== this.epoch || !await this.loadDirectory(epoch, 'reload')) throw error;
      if (!this.state.accounts.some(account => account.id === row.accountId)) {
        await this.run(async current => { await this.loadSelected(current); return true; }, 'select');
        throw error;
      }
      return fetch();
    }
  }
  private async refreshDetail(row: LocatedMailSummary, epoch: number, cached?: LocatedMailMessage) {
    if (this.upgrading.get(row.key) === epoch) return;
    this.upgrading.set(row.key, epoch);
    try {
      const detail = cached && this.state.features.messagePreview && !needsDetailRefresh(cached, this.state.features)
        ? { ...cached, ...await this.client.markRead(row.accountId, row.folderId, row.id) }
        : await this.fetchDetail(row, epoch);
      this.refreshUnreadAfterRead(row, detail.unread);
      const refreshed = row.unread || detail.templateVersion || detail.templateLayout || Array.isArray(detail.attachments);
      if (this.epoch !== epoch || !refreshed || !this.state.messages.some(item => item.key === row.key)) return;
      const message = locateMail(detail, row.accountId, row.folderId);
      this.cache.saveDetail(message);
      this.combined?.setUnread(message, message.unread);
      this.update({ message: this.state.message?.key === row.key ? message : this.state.message,
        messages: this.state.messages.map(item => item.key === row.key ? { ...item, unread: message.unread } : item) });
    } catch { /* Keep the previous offline copy available until its metadata can be refreshed. */ }
    finally { if (this.upgrading.get(row.key) === epoch) this.upgrading.delete(row.key); }
  }
  cancelOpen = () => {
    this.readerVersion++;
    this.opening = undefined;
    this.update({ openingKey: '' });
  };
  closeMessage = () => { this.cancelOpen(); this.update({ message: null }); };
  cancelOAuth = () => {
    this.authorizationVersion++;
    this.authorizationId = '';
    this.update({ oauthPending: false, authorizationUrl: '' });
  };
  private async accountChanged(id?: string) {
    this.directory.invalidatePending();
    this.cache.accounts(this.state.accounts, Date.now());
    this.previews.setRows([]);
    this.client.inboxUnread.invalidate();
    // The write succeeded even if navigation supersedes its list reload.
    await this.run(async epoch => {
      if (await this.loadDirectory(epoch)) await this.loadSelected(epoch, id);
      return true;
    }, 'select');
    return true;
  }
  private async startOAuth(session: number, provider: MailProvider, email: string) {
    const version = this.authorizationVersion;
    const grant = await this.client.start(provider, email.trim());
    if (session !== this.session || version !== this.authorizationVersion) return false;
    const authorizationUrl = authorizedProviderUrl(provider, grant.url);
    this.authorizationId = grant.id;
    this.update({ oauthPending: true, authorizationUrl });
    await this.openUrl(authorizationUrl);
    return false;
  }
  connect = (
    provider: MailProvider, email: string, code: string, options?: MailAuthMethod | MailConnectionOptions,
  ) => this.mutate('changingAccount', async session => {
    const { method, servers } = typeof options === 'string' ? { method: options, servers: undefined } : options ?? {};
    const available = this.state.providerMethods[provider];
    const selected = method ?? available?.[0] ?? legacyMailMethod(provider);
    if ((method || this.catalogLoaded) && !available?.includes(selected)) throw new Error('client.mail.unavailable');
    if (selected === 'oauth') return this.startOAuth(session, provider, email);
    if (!code.trim()) throw new Error('client.mail.invalid');
    if (provider === 'gmail' && !isValidGmailAppPassword(code)) throw new Error('client.mail.invalid');
    let credential = code.trim();
    if (provider === 'other') credential = code;
    if (provider === 'gmail') credential = normalizeGmailAppPassword(code);
    if (provider === 'other' && (!servers || !isValidMailServers(servers))) throw new Error('client.mail.invalid');
    const settings = servers && { ...servers, imapHost: servers.imapHost.trim(), smtpHost: servers.smtpHost.trim() };
    const account = await this.client.connect(provider, email.trim(), credential, { method: selected, servers: settings });
    return this.linked(session, account);
  });
  private linked(session: number, account: MailAccount) {
    if (session !== this.session) return false;
    if (this.state.accounts.some(item => item.id === account.id)) this.cache.rebind(account.id);
    this.update({ accounts: [...this.state.accounts.filter(item => item.id !== account.id), account] });
    return this.accountChanged(account.id);
  }
  finishOAuth = (code: string) => this.mutate('changingAccount', async session => {
    if (!this.authorizationId) return false;
    const account = await this.client.finish(this.authorizationId, code.trim());
    if (session !== this.session) return false;
    this.cancelOAuth();
    return this.linked(session, account);
  });
  disconnect = (id = this.state.accountId) => this.mutate('changingAccount', async session => {
    if (!this.state.accounts.some(account => account.id === id)) return false;
    await this.client.remove(id);
    if (session !== this.session) return false;
    this.cache.remove(id, Date.now());
    const accounts = this.state.accounts.filter(account => account.id !== id);
    if (id === this.state.accountId || this.state.allInboxes) {
      this.combined = null;
      this.update({ ...emptyView(), accountId: '', allInboxes: this.state.allInboxes && accounts.length > 1 });
    }
    this.update({ accounts });
    return this.accountChanged();
  });
  markAllRead = () => this.mutate('changingAccount', async session => {
    const { accountId, folderId, allInboxes, features } = this.state;
    if (!features.markAllRead || allInboxes || !accountId || folderId.toUpperCase() !== INBOX_FOLDER) return false;
    const { cursor, source } = await this.client.markAllRead(accountId, this.client.inboxUnread.cursor(accountId));
    if (this.session !== session) return false;
    this.cache.markInboxRead(accountId, source, cursor);
    this.client.inboxUnread.clearAccount(accountId);
    if (this.state.accountId === accountId || this.state.allInboxes) await this.refreshMessages();
    return true;
  });
  sendFrom = (accountId: string, draft: MailDraft) => this.mutate('sending', async () => {
    if (!this.state.accounts.some(account => account.id === accountId)) throw Error('client.mail.notFound');
    if (draft.attachments?.length) {
      if (!this.state.features.attachments) throw Error('client.mail.unavailable');
      if (!validDraftAttachments(draft.attachments)) throw Error('client.mail.attachmentTooLarge');
    }
    await this.client.send(accountId, { ...draft, to: draft.to.trim() });
    return true;
  });
  send = (to: string, subject: string, body: string, inReplyTo?: string) =>
    this.sendFrom(this.state.accountId, { to, subject, body, inReplyTo });
}
