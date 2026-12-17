import { useEffect, useMemo } from 'react';
import { browserLoungeRuntime, type LoungeRuntime } from '../lounge/runtime';
import type { MailboxCacheStorage } from './cache';
import type { MailboxClient } from './client';
import { MailboxStore } from './store';

type Lifecycle = Pick<LoungeRuntime, 'subscribe' | 'isVisible'>;
type OpenUrl = (url: string) => Promise<void>;
type RefreshTrigger = 'poll' | 'enter' | 'status';
type MailView = ReturnType<MailboxStore['snapshot']>;
const BACKGROUND_CHECK_MS = 60_000;
const RECONCILE_MS = 5 * 60_000;
const inboxKey = (state: MailView) => state.allInboxes ? '' : state.accountId;
const occupied = (view: MailView) => view.busy || view.changingAccount || view.sending ||
  view.message || view.openingKey || view.oauthPending;
const browserLifecycle: Lifecycle = {
  isVisible: () => document.visibilityState !== 'hidden',
  subscribe: browserLoungeRuntime.subscribe,
};

export class MailboxSession {
  readonly store: MailboxStore;
  private openUrl?: OpenUrl;
  private runtime?: Lifecycle;
  private pageActive = true;
  private lastRefresh = -Infinity;
  private lastDirectoryCheck = -Infinity;
  private lastSelection = -Infinity;
  private lastVersion?: string;
  private lastInbox?: string;

  constructor(readonly client: MailboxClient, cache?: MailboxCacheStorage) {
    this.store = new MailboxStore(client, async url => { await this.openUrl?.(url); }, cache, false);
  }

  private version(state: MailView) {
    return state.folderId.toUpperCase() === 'INBOX'
      ? this.client.inboxUnread.version(state.accountId, state.allInboxes) : undefined;
  }

  private due(trigger: RefreshTrigger, state: MailView, version?: string) {
    const sameInbox = this.lastInbox === inboxKey(state);
    if (trigger === 'status' && !version) return false;
    if (trigger === 'enter' && (state.error || !state.accounts.length)) return true;
    const current = !state.error && !state.partialAccountIds.length;
    const elapsed = Date.now() - (current ? Math.max(this.lastRefresh, this.lastSelection) : this.lastRefresh);
    const interval = this.client.inboxUnread.interval.snapshot() * 1000;
    if (version && sameInbox) {
      if (this.lastVersion && this.lastVersion !== version) return true;
      // The initial unread result may arrive after the first page. Record it once without repeating that read.
      if (!this.lastVersion && elapsed < interval) this.lastVersion = version;
      if (this.lastVersion === version && current) {
        return Date.now() - this.lastDirectoryCheck >= Math.max(RECONCILE_MS, interval);
      }
    }
    // Older servers and non-inbox folders have no comparable cursor. Keep a slower background fallback.
    return elapsed >= (this.listVisible ? interval : Math.max(interval, BACKGROUND_CHECK_MS));
  }

  private get listVisible() {
    return !!this.openUrl && this.pageActive && (this.runtime?.isVisible() ?? true);
  }

  private refresh(trigger: RefreshTrigger, state: MailView, changed: boolean) {
    if (trigger === 'enter' || this.lastRefresh - this.lastDirectoryCheck >= RECONCILE_MS) {
      this.lastDirectoryCheck = this.lastRefresh;
      return this.store.refresh();
    }
    if (!changed && !state.error && state.partialAccountIds.length) return this.store.retryInboxes();
    if (changed && !state.error && !state.partialAccountIds.length) return this.store.refreshMessages();
    return this.store.poll();
  }

  private refreshIfDue(trigger: RefreshTrigger) {
    this.store.setListVisible(this.listVisible);
    const state = this.store.snapshot();
    const version = this.version(state);
    const inbox = inboxKey(state);
    if (occupied(state)) {
      // Keep the first comparable status while the page loads. Newer arrivals need just one follow-up.
      if (state.busy && version && (this.lastInbox !== inbox || !this.lastVersion)) {
        this.lastInbox = inbox;
        this.lastVersion = version;
      }
      return;
    }
    if (!this.due(trigger, state, version)) return;
    const now = Date.now();
    const changed = !!version && !!this.lastVersion && this.lastInbox === inbox && version !== this.lastVersion;
    this.lastRefresh = now;
    this.lastInbox = inbox;
    this.lastVersion = version;
    void this.refresh(trigger, state, changed).then(ok => {
      if (!ok || this.lastRefresh !== now) return;
      const fresh = this.store.snapshot();
      if (this.lastInbox !== inboxKey(fresh)) this.lastVersion = undefined;
      this.lastInbox = inboxKey(fresh);
      this.lastVersion ??= this.version(fresh);
      if (this.version(fresh) !== this.lastVersion) this.refreshIfDue('status');
    });
  }

  start(runtime: Lifecycle) {
    this.runtime = runtime;
    let previous = this.store.snapshot();
    const stopSelection = this.store.subscribe(() => {
      const view = this.store.snapshot();
      const changed = previous.folderId && (view.query !== previous.query || view.folderId !== previous.folderId ||
        inboxKey(view) !== inboxKey(previous));
      previous = view;
      if (!view.busy || !view.folderId) return;
      // Starting a new search, folder or account just before a legacy timer tick already loads its first page.
      if (changed) this.lastSelection = Date.now();
      if (this.lastInbox === inboxKey(view)) return;
      this.lastInbox = inboxKey(view);
      this.lastVersion = this.version(view);
    });
    const refresh = () => {
      // Suspended apps resume here through the lifecycle subscription. Linked inboxes can
      // keep updating while the OS still lets the timer run in the background.
      if (runtime.isVisible() || this.store.snapshot().accounts.length) this.refreshIfDue('poll');
    };
    refresh();
    const unsubscribe = runtime.subscribe(refresh);
    const stopStatus = this.client.inboxUnread.subscribe(() => this.refreshIfDue('status'));
    const stopTimer = this.client.inboxUnread.interval.schedule(refresh);
    return () => {
      stopTimer();
      stopStatus();
      stopSelection();
      unsubscribe();
      this.lastRefresh = -Infinity;
      this.lastDirectoryCheck = -Infinity;
      this.lastSelection = -Infinity;
      this.lastInbox = undefined;
      this.lastVersion = undefined;
      this.runtime = undefined;
      this.store.dispose();
    };
  }

  enter(openUrl: OpenUrl) {
    this.openUrl = openUrl;
    this.refreshIfDue('enter');
    return () => {
      this.openUrl = undefined;
      this.store.setListVisible(false);
      this.store.closeMessage();
      this.store.cancelOAuth();
    };
  }

  setPageActive(active: boolean) {
    if (active === this.pageActive) return;
    this.pageActive = active;
    this.store.setListVisible(this.listVisible);
    if (this.listVisible) this.refreshIfDue('enter');
  }
}

export function useMailboxSession(client: MailboxClient | undefined, cache?: MailboxCacheStorage,
  runtime: Lifecycle = browserLifecycle) {
  const mailbox = useMemo(() => client && new MailboxSession(client, cache), [client, cache]);
  useEffect(() => mailbox?.start(runtime), [mailbox, runtime]);
  return mailbox;
}
