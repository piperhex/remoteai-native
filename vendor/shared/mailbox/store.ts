import {
  authorizedProviderUrl, locateMail, type MailAccount, type MailboxClient, type MailDraft,
  type MailConnectionOptions, type LocatedMailMessage, type LocatedMailSummary, type MailProvider,
} from './client';
import { INBOX_FOLDER } from './combinedInbox';
import { MailDetailPreloader } from './detailPreloader';
import { DirectoryError, initialFolder, MailboxDirectory, visibleFolders, type DirectoryPolicy } from './directory';
import { MailListing } from './listing';
import { MailboxCache, type MailboxCacheStorage } from './cache';
import {
  isValidGmailAppPassword, legacyMailMethod, normalizeGmailAppPassword, type MailAuthMethod,
} from './providers';
import { isValidMailServers } from './servers';
import { validDraftAttachments } from './attachments';
import { emptyView, inboxFolder, initialState, mailError, needsDetailRefresh } from './storeState';
export { mailError } from './storeState';

type ReadOperation = 'read' | 'select' | 'more' | 'refresh';
const accountsChanged = (before: MailAccount[], after: MailAccount[]) =>
  before.length !== after.length || before.some(item => !after.some(current => current.id === item.id));

export class MailboxStore {
  private state = initialState();
  private epoch = 0;
  private readerVersion = 0;
  private sourceVersion = 0;
  private opening?: { key: string; epoch: number; promise: Promise<boolean> };
  private upgrading = new Map<string, number>();
  private session = 0;
  private listing: MailListing;
  private cache: MailboxCache;
  private directory: MailboxDirectory;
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
    this.listing = new MailListing(client, this.cache, {
      snapshot: this.snapshot, current: epoch => epoch === this.epoch, visible: () => this.preloadList,
      update: patch => this.update(patch), closeMessage: () => this.closeMessage(),
      sourceChanged: () => {
        // A background refresh can rebind the selected account without changing its ID, folder or UIDs.
        this.sourceVersion++;
        if (this.opening) this.cancelOpen();
        this.directory.invalidatePending();
        this.showScope(this.state.accountId, this.state.folderId, this.state.allInboxes);
      },
    });
  }
  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private update(patch: Partial<typeof this.state>) {
    this.state = { ...this.state, ...patch };
    if (patch.busy !== undefined || patch.loadingMore !== undefined || patch.message !== undefined) {
      this.previews.setPaused(this.state.busy || this.state.loadingMore || !!this.state.message);
    }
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
      if (epoch === this.epoch) {
        this.update({ busy: false, loadingMore: false });
        this.checkVisibleHistory();
      }
    }
  }
  private async readWithRecovery(epoch: number, work: (epoch: number) => Promise<boolean>, readsDirectory: boolean) {
    if (!readsDirectory && this.state.catalogLoaded && !this.cache.directory()) {
      const previous = this.state.accounts;
      if (!await this.loadDirectory(epoch)) return false;
      const { accounts, accountId, allInboxes } = this.state;
      if (allInboxes ? accountsChanged(previous, accounts) : accountId && !accounts.some(item => item.id === accountId)) {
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
    this.listing.recovery = { epoch, restart };
    try {
      if (restart || accountsChanged(previous, accounts)) {
        await this.loadSelected(epoch);
      } else if (this.state.partialAccountIds.length) return await this.listing.retry(epoch);
      else return await work(epoch);
      return true;
    } finally {
      if (this.listing.recovery?.epoch === epoch) this.listing.recovery = undefined;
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
    this.listing.reset();
    ++this.session;
    this.hydrated = false;
    this.authorizationId = '';
    this.opening = undefined;
    this.state = initialState();
  };
  clearError = () => this.update({ error: '' });
  setVisibleRange = (startIndex: number, endExclusive: number) => {
    this.listing.setRange(startIndex, endExclusive);
    this.checkVisibleHistory();
    this.previews.setVisibleRange(startIndex, endExclusive);
  };
  private checkVisibleHistory() {
    const { busy, error, showingCached, partialAccountIds } = this.state;
    if (!this.preloadList || busy || error || showingCached || partialAccountIds.length) return;
    if (this.listing.needsPage()) void this.more();
  }
  setListVisible(visible: boolean) {
    if (visible === this.preloadList) return;
    this.preloadList = visible;
    if (visible) this.checkVisibleHistory();
    else {
      this.listing.setRange(0, 0);
      if (this.opening) this.cancelOpen();
    }
    this.previews.setRows(visible && this.state.features.messagePreview ? this.state.messages : []);
  }
  private showScope(accountId: string, folderId: string, allInboxes = false) {
    const scope = { accountId, folderId, allInboxes, query: this.state.query };
    const cached = this.cache.view(scope);
    const sameScope = this.state.allInboxes === allInboxes && this.state.accountId === accountId &&
      this.state.folderId === folderId;
    this.directory.selectAccount(accountId);
    this.listing.reset(scope);
    const same = sameScope && cached?.messages.some(row => row.key === this.state.message?.key);
    const folders = allInboxes ? [] : visibleFolders(this.cache.folders(accountId), folderId, null);
    this.update({ ...emptyView(), ...scope, folders, message: same ? this.state.message : null,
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
      const folder = view?.folderId || initialFolder(accountId, this.cache.folders(accountId));
      this.showScope(accountId, folder, view?.allInboxes);
    }
  }
  private async loadAccount(epoch: number, id: string, previousFolder = '') {
    if (epoch !== this.epoch) return;
    const folderId = initialFolder(id, this.cache.folders(id), previousFolder);
    this.showScope(id, folderId);
    if (!id) return;
    const request = this.cache.folderRequest(id);
    const listing = this.listing.select(epoch);
    const directory = this.directory.folders(id, !!this.state.features.deferredFolderCounts, folders => {
      if (id !== this.state.accountId) return false;
      const { query, total, showingCached, folderId: selected } = this.state;
      const hasCount = folders.some(folder => folder.id === selected && folder.total !== undefined);
      const current = visibleFolders(folders, selected, query || (showingCached && hasCount) ? null : total);
      this.cache.saveFolders(id, current, request);
      this.update({ folders: current });
      return true;
    });
    try { await listing; }
    catch (error) {
      if (epoch !== this.epoch || mailError(error) !== 'client.mail.notFound') throw error;
      const folders = await directory;
      if (!folders || epoch !== this.epoch || folders.some(item => item.id === folderId)) throw error;
      this.cache.saveFolders(id, folders, request);
      const fallback = inboxFolder(folders)?.id ?? '';
      this.showScope(id, fallback);
      this.cache.rememberSelection(this.state);
      await this.listing.select(epoch);
    }
  }
  private async selectCombined(epoch: number) {
    this.showScope('', INBOX_FOLDER, true);
    await this.listing.select(epoch);
  }
  private async loadSelected(epoch: number, preferred?: string) {
    const accounts = this.state.accounts;
    const id = accounts.find(item => item.id === (preferred || this.state.accountId))?.id ?? accounts[0]?.id ?? '';
    if (preferred && id) this.rememberAccount(id);
    if (!preferred && this.state.allInboxes && accounts.length > 1) return this.selectCombined(epoch);
    await this.loadAccount(epoch, id, id === this.state.accountId ? this.state.folderId : '');
  }
  private async loadDirectory(epoch: number, policy: DirectoryPolicy = 'cached') {
    const directory = await this.directory.read(() => epoch === this.epoch, policy);
    if (!directory || epoch !== this.epoch) return false;
    const initial = !this.state.catalogLoaded;
    this.update({ ...directory, catalogLoaded: true });
    const open = this.state.message;
    if (policy !== 'reload' && open && directory.accounts.some(account => account.id === open.accountId) &&
      ((initial && open.unread) || needsDetailRefresh(open, this.state.features))) {
      void this.refreshDetail(open, epoch, open);
    }
    if (!this.state.features.search) this.update({ query: '' });
    return true;
  }
  refresh = () => this.refreshFromDirectory('accounts');
  poll = () => this.state.folderId && this.state.catalogLoaded && !this.state.error && !this.state.partialAccountIds.length
    ? this.refreshList(true) : this.refreshFromDirectory(this.state.catalogLoaded ? 'cached' : 'accounts');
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
  refreshMessages = () => this.refreshList(false);
  private refreshList = (polling: boolean) => this.run(async epoch => {
    const { allInboxes, folderId } = this.state;
    if (allInboxes) await this.selectCombined(epoch);
    else if (folderId) {
      this.update({ showingCached: !!this.cache.view(this.state) });
      await this.listing.select(epoch, polling);
    } else if (await this.loadDirectory(epoch)) await this.loadSelected(epoch);
    return true;
  }, polling ? 'read' : 'select');
  selectAllInboxes = async () => {
    if (this.state.accounts.length < 2) return false;
    return this.run(async epoch => {
      this.update({ query: '' });
      this.cache.rememberSelection({ accountId: '', allInboxes: true, folderId: INBOX_FOLDER, query: '' });
      await this.selectCombined(epoch);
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
      await this.listing.select(epoch);
      return true;
    }, 'select');
  };
  search = async (value: string) => {
    if (!this.state.features.search || !this.state.folderId) return false;
    return this.run(async epoch => {
      const query = value.trim();
      this.update({ query, message: null });
      this.cache.rememberSelection(this.state);
      if (this.state.allInboxes) await this.selectCombined(epoch);
      else {
        this.showScope(this.state.accountId, this.state.folderId);
        await this.listing.select(epoch);
      }
      return true;
    }, 'select');
  };
  more = () => this.run(epoch => this.listing.more(epoch), 'more');
  retryInboxes = () => this.run(epoch => this.listing.retry(epoch));
  canOpenMessage = (row: LocatedMailSummary) => row.key !== this.state.openingKey;
  private stillPresent(row: LocatedMailSummary) {
    return this.state.messages.some(item => item.key === row.key) || this.listing.combined?.has(row);
  }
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
    const source = this.sourceVersion;
    const stamp = this.cache.detailStamp(row);
    if (this.state.features.messagePreview || this.cache.hasDetail(row.key) || this.cache.canReadDetails()) {
      const cached = await this.previews.open(row);
      if (version !== this.readerVersion || selection !== this.epoch || !this.stillPresent(row)) return false;
      if (cached) {
        const addresses = cached.to === undefined && row.to ? { to: row.to, cc: row.cc } : {};
        const message = { ...cached, ...addresses, unread: row.unread };
        this.update({ message });
        const refresh = row.unread || needsDetailRefresh(message, this.state.features);
        if (refresh && this.state.catalogLoaded && !this.state.error) {
          void this.refreshDetail(row, selection, message);
        }
        return true;
      }
    }
    const fetch = async (epoch: number) => {
      const detail = await this.fetchDetail(row, epoch, source);
      if (source !== this.sourceVersion) return false;
      this.refreshUnreadAfterRead(row, detail.unread);
      if (epoch !== this.epoch || !this.stillPresent(row)) return false;
      const message = locateMail(detail, row.accountId, row.folderId);
      if (!this.cache.saveDetail(message, 'opened', stamp)) return false;
      this.listing.combined?.setUnread(message, message.unread);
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
  private async fetchDetail(row: LocatedMailSummary, epoch: number, source: number) {
    const fetch = () => this.client.message(row.accountId, row.folderId, row.id);
    try { return await fetch(); }
    catch (error) {
      const current = () => source === this.sourceVersion && epoch === this.epoch;
      if (!current() || !await this.loadDirectory(epoch, 'reload') || !current()) throw error;
      if (!this.state.accounts.some(account => account.id === row.accountId)) {
        await this.run(async current => { await this.loadSelected(current); return true; }, 'select');
        throw error;
      }
      return fetch();
    }
  }
  private async refreshDetail(row: LocatedMailSummary, epoch: number, cached?: LocatedMailMessage) {
    const source = this.sourceVersion;
    const key = source + ':' + row.key;
    if (this.upgrading.get(key) === epoch) return;
    const stamp = this.cache.detailStamp(row);
    this.upgrading.set(key, epoch);
    try {
      const detail = cached && this.state.features.messagePreview && !needsDetailRefresh(cached, this.state.features)
        ? { ...cached, ...await this.client.markRead(row.accountId, row.folderId, row.id) }
        : await this.fetchDetail(row, epoch, source);
      if (source !== this.sourceVersion) return;
      this.refreshUnreadAfterRead(row, detail.unread);
      const refreshed = row.unread || detail.templateVersion || detail.templateLayout ||
        Array.isArray(detail.attachments) || Array.isArray(detail.to);
      if (this.epoch !== epoch || !refreshed || !this.stillPresent(row)) return;
      const message = locateMail(detail, row.accountId, row.folderId);
      if (!this.cache.saveDetail(message, 'opened', stamp)) return;
      this.listing.combined?.setUnread(message, message.unread);
      this.update({ message: this.state.message?.key === row.key ? message : this.state.message,
        messages: this.state.messages.map(item => item.key === row.key ? { ...item, unread: message.unread } : item) });
    } catch { /* Keep the previous offline copy available until its metadata can be refreshed. */ }
    finally { if (this.upgrading.get(key) === epoch) this.upgrading.delete(key); }
  }
  cancelOpen = () => {
    this.previews.cancelOpen();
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
    if ((method || this.state.catalogLoaded) && !available?.includes(selected)) {
      throw new Error('client.mail.unavailable');
    }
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
      this.listing.reset();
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
