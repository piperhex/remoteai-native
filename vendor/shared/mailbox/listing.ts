import { cacheRequestTime, type MailboxCache } from './cache';
import type { LocatedMailSummary, MailboxClient } from './client';
import { CombinedInbox } from './combinedInbox';
import { visibleFolders } from './directory';
import { FolderPages } from './folderPages';
import { MailHistory, type ListPage, type PageStart } from './history';
import { knownPage } from './incremental';
import { mailError, type initialState } from './storeState';

type MailState = ReturnType<typeof initialState>;
interface Host {
  snapshot: () => MailState;
  current: (epoch: number) => boolean;
  visible: () => boolean;
  update: (patch: Partial<MailState>) => void;
  sourceChanged: () => void;
  closeMessage: () => void;
}

export class MailListing {
  private history = new MailHistory();
  private folder = new FolderPages();
  private scope = '';
  private retryStart?: PageStart;
  combined: CombinedInbox | null = null;
  recovery?: { epoch: number; restart: boolean };

  constructor(private client: MailboxClient, private cache: MailboxCache, private host: Host) {}

  reset(scope?: Pick<MailState, 'accountId' | 'allInboxes' | 'folderId' | 'query'>) {
    const key = scope ? JSON.stringify([scope.accountId, scope.allInboxes, scope.folderId, scope.query]) : '';
    if (!key || key !== this.scope) this.history = new MailHistory();
    this.scope = key;
    this.combined = null;
    this.retryStart = undefined;
  }

  setRange(start: number, end: number) { this.history.setRange(start, end); }
  needsPage() { return this.history.needsPage(this.host.snapshot().messages); }

  private save(requested: number, start: PageStart | undefined, page: ListPage) {
    const state = this.host.snapshot();
    const head = state.allInboxes ? undefined : this.folder.head;
    const cached = this.cache.view(state);
    const history = this.history.retain(state.messages, cached?.history?.depth ?? cached?.messages.length);
    const view = { ...state, head, history, next: history ? undefined : state.next };
    const checked = { from: start?.offset ?? 0, to: page.messages.length, hasMore: !!page.next };
    const absent = this.cache.saveView(view, state.accounts, requested, checked);
    if (state.message && absent(state.message.key)) this.host.closeMessage();
  }

  private readPage(epoch: number): MailboxClient['messages'] {
    return async (account, folder, before, options) => {
      const state = this.host.snapshot();
      const incremental = state.features.incrementalList && this.recovery?.epoch !== epoch;
      const rows = incremental ? this.cache.view(state)?.messages : undefined;
      // A flag-only reference cannot supply the addresses missing from older cached summaries.
      const candidates = rows && knownPage(rows, account, folder, before);
      const known = state.features.messageRecipients ? candidates?.filter(row => row.to !== undefined) : candidates;
      const request = known?.length ? {
        ...(typeof options === 'string' ? { order: options } : options), known,
      } : options;
      const page = await this.client.messages(account, folder, before, request);
      if (this.host.current(epoch) && this.cache.observeSource(account, page.source)) {
        this.host.sourceChanged();
        throw Error('client.mail.changed');
      }
      return page;
    };
  }

  async select(epoch: number, polling = false) {
    const { allInboxes, accounts, query, folderId } = this.host.snapshot();
    if (!this.host.current(epoch) || !folderId) return;
    this.retryStart = undefined;
    this.combined = allInboxes ? new CombinedInbox(accounts, { messages: this.readPage(epoch) }, query) : null;
    if (this.combined) await this.loadCombined(epoch);
    else await this.loadFolder(epoch, undefined, polling);
  }

  private async loadFolder(epoch: number, start?: PageStart, polling = false) {
    const requested = cacheRequestTime();
    const { messages: rows, accountId, folderId, query, features } = this.host.snapshot();
    const read = this.readPage(epoch);
    const restart = this.recovery?.epoch === epoch && this.recovery.restart;
    const page = await this.folder.load({
      accountId, folderId, start, rows,
      read: cursor => read(accountId, folderId, cursor, query ? { query } : undefined),
      current: () => this.host.current(epoch),
      retainedNext: (head, total) => features.incrementalList || restart
        ? undefined : this.cache.retainedTail(this.host.snapshot(), head, total)?.next,
    });
    if (!page || !this.host.current(epoch)) return;
    const view = this.history.commit(page, restart ? [] : rows, start, polling);
    this.host.update({ ...view, messages: this.cache.reconcile(view.messages, requested), showingCached: false });
    this.save(requested, start, page);
    const folders = visibleFolders(this.cache.folders(accountId), folderId, query ? null : page.total);
    if (folders !== this.host.snapshot().folders) this.host.update({ folders });
  }

  private async loadCombined(epoch: number, start?: PageStart) {
    const requested = cacheRequestTime();
    const combined = this.combined;
    if (!combined) return;
    const state = this.host.snapshot();
    const restarting = this.recovery?.epoch === epoch && this.recovery.restart;
    const cached = !start && state.showingCached ? this.cache.view(state)?.messages : undefined;
    const previous = restarting ? [] : cached ?? state.messages;
    const current = () => this.host.current(epoch) && this.combined === combined;
    const retained = () => {
      const now = this.host.snapshot();
      if (!restarting && (this.history.scrolled || now.message || now.openingKey)) return now.messages;
      return previous;
    };
    const interim = () => this.cache.reconcile(combined.mergeCached(retained()), requested);
    const progress = () => {
      if (this.host.visible()) this.host.update({ messages: interim(), next: '', total: null });
    };
    const page = await combined.load(current, this.host.visible, start ? undefined : progress);
    if (!this.host.current(epoch)) return;
    if (!current()) throw Error('client.mail.changed');
    this.retryStart = undefined;
    if (page.partialAccountIds.length && (state.showingCached || this.history.deferred)) {
      this.retryStart = start;
      const total = page.partialAccountIds.length === state.accounts.length ? state.total : null;
      const messages = start ? state.messages : interim();
      this.host.update({ messages, partialAccountIds: page.partialAccountIds, total, next: '' });
      return;
    }
    const baseline = retained();
    const rows = start || !baseline.length ? previous : combined.mergeCached(baseline);
    if (!start && page.canSeek) page.canSeek = combined.covers(rows);
    const view = this.history.commit(page, rows, start);
    this.host.update({ ...view, messages: this.cache.reconcile(view.messages, requested), showingCached: false });
    if (!page.partialAccountIds.length) this.save(requested, start, page);
  }

  async retry(epoch: number) {
    const combined = this.combined;
    if (!combined || !this.host.snapshot().partialAccountIds.length) return false;
    try { await combined.retry(() => this.host.current(epoch) && this.combined === combined); }
    catch (error) {
      if (!this.host.current(epoch) || this.recovery?.epoch !== epoch ||
        mailError(error) !== 'client.mail.changed') throw error;
      this.recovery.restart = true;
      await this.select(epoch);
      return true;
    }
    if (!this.host.current(epoch)) return false;
    if (this.combined !== combined) throw Error('client.mail.changed');
    await this.loadCombined(epoch, this.retryStart);
    return true;
  }

  private async advance(epoch: number, start: PageStart, rows: LocatedMailSummary[]) {
    if (!this.combined) return this.loadFolder(epoch, start);
    if (start.seek) this.combined.seek(rows.slice(0, start.offset));
    else this.combined.more();
    await this.loadCombined(epoch, start);
  }

  async more(epoch: number) {
    const { messages, next } = this.host.snapshot();
    if (!next && !this.needsPage()) return true;
    const start = this.history.pageStart(messages);
    try { await this.advance(epoch, start, messages); }
    catch (error) {
      // A cached anchor may have been deleted. Try one nearby UID before falling back to a fresh head.
      if (!this.host.current(epoch) || this.host.snapshot().messages !== messages ||
          mailError(error) !== 'client.mail.changed') throw error;
      const earlier = this.history.previousAnchor(messages, start);
      if (!earlier) throw error;
      await this.advance(epoch, earlier, messages);
    }
    return true;
  }
}
