import { useEffect, useMemo } from 'react';
import { browserLoungeRuntime, type LoungeRuntime } from '../lounge/runtime';
import type { MailboxCacheStorage } from './cache';
import type { MailboxClient } from './client';
import { MailboxStore } from './store';

const REFRESH_INTERVAL_MS = 60_000;
type Lifecycle = Pick<LoungeRuntime, 'subscribe' | 'isVisible'>;
type OpenUrl = (url: string) => Promise<void>;
const browserLifecycle: Lifecycle = {
  isVisible: () => document.visibilityState !== 'hidden',
  subscribe: browserLoungeRuntime.subscribe,
};

export class MailboxSession {
  readonly store: MailboxStore;
  private openUrl?: OpenUrl;
  private lastRefresh = -Infinity;

  constructor(readonly client: MailboxClient, cache?: MailboxCacheStorage) {
    this.store = new MailboxStore(client, async url => { await this.openUrl?.(url); }, cache, false);
  }

  private refreshIfDue(retry = false) {
    const state = this.store.snapshot();
    if (state.busy || state.changingAccount || state.sending) return;
    if (!(retry && state.error) && Date.now() - this.lastRefresh < REFRESH_INTERVAL_MS) return;
    this.lastRefresh = Date.now();
    void this.store.refresh();
  }

  start(runtime: Lifecycle) {
    const refresh = () => {
      // Suspended apps resume here through the lifecycle subscription. Linked inboxes can
      // keep updating while the OS still lets the timer run in the background.
      if (!this.openUrl && (runtime.isVisible() || this.store.snapshot().accounts.length)) this.refreshIfDue();
    };
    refresh();
    const unsubscribe = runtime.subscribe(refresh);
    const timer = setInterval(refresh, REFRESH_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      unsubscribe();
      this.lastRefresh = -Infinity;
      this.store.dispose();
    };
  }

  enter(openUrl: OpenUrl) {
    this.openUrl = openUrl;
    this.store.setListVisible(true);
    this.refreshIfDue(true);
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
