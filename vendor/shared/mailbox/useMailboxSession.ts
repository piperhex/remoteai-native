import { useEffect, useMemo } from 'react';
import { browserLoungeRuntime, type LoungeRuntime } from '../lounge/runtime';
import type { MailboxCacheStorage } from './cache';
import type { MailboxClient } from './client';
import { MailboxStore } from './store';

type Lifecycle = Pick<LoungeRuntime, 'subscribe' | 'isVisible'>;
type OpenUrl = (url: string) => Promise<void>;
type RefreshTrigger = 'poll' | 'enter' | 'status';
type MailView = ReturnType<MailboxStore['snapshot']>;
const occupied = (view: MailView) => view.busy || view.changingAccount || view.sending ||
  view.message || view.openingKey || view.oauthPending;
const browserLifecycle: Lifecycle = {
  isVisible: () => document.visibilityState !== 'hidden',
  subscribe: browserLoungeRuntime.subscribe,
};

export class MailboxSession {
  readonly store: MailboxStore;
  private openUrl?: OpenUrl;
  private lastRefresh = -Infinity;
  private lastVersion?: string;
  private lastInbox?: string;

  constructor(readonly client: MailboxClient, cache?: MailboxCacheStorage) {
    this.store = new MailboxStore(client, async url => { await this.openUrl?.(url); }, cache, false);
  }

  private due(trigger: RefreshTrigger, state: MailView, version?: string) {
    const sameInbox = this.lastInbox === (state.allInboxes ? '' : state.accountId);
    if (version && this.lastVersion && sameInbox && version !== this.lastVersion) return true;
    if (trigger === 'status' && !version) return false;
    if (trigger === 'enter' && state.error) return true;
    if (version && sameInbox && version === this.lastVersion && !state.error && !state.partialAccountIds.length) {
      return false;
    }
    // A newly selected view has just fetched its list. Establish a status baseline on the next scheduled check.
    return Date.now() - this.lastRefresh >= this.client.inboxUnread.interval.snapshot() * 1000;
  }

  private refreshIfDue(trigger: RefreshTrigger) {
    const state = this.store.snapshot();
    if (occupied(state)) return;
    const version = this.openUrl && state.folderId.toUpperCase() === 'INBOX'
      ? this.client.inboxUnread.version(state.accountId, state.allInboxes) : undefined;
    if (!this.due(trigger, state, version)) return;
    this.lastRefresh = Date.now();
    this.lastInbox = state.allInboxes ? '' : state.accountId;
    this.lastVersion = version;
    void this.store.refresh();
  }

  start(runtime: Lifecycle) {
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
      unsubscribe();
      this.lastRefresh = -Infinity;
      this.lastVersion = undefined;
      this.store.dispose();
    };
  }

  enter(openUrl: OpenUrl) {
    this.openUrl = openUrl;
    this.store.setListVisible(true);
    this.refreshIfDue('enter');
    return () => {
      this.openUrl = undefined;
      this.store.setListVisible(false);
      this.store.closeMessage();
      this.store.cancelOAuth();
    };
  }
}

export function useMailboxSession(client: MailboxClient | undefined, cache?: MailboxCacheStorage,
  runtime: Lifecycle = browserLifecycle) {
  const mailbox = useMemo(() => client && new MailboxSession(client, cache), [client, cache]);
  useEffect(() => mailbox?.start(runtime), [mailbox, runtime]);
  return mailbox;
}
