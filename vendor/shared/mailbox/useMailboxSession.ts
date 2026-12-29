import { useEffect, useMemo } from 'react';
import { browserLoungeRuntime, type LoungeRuntime } from '../lounge/runtime';
import type { MailboxCacheStorage } from './cache';
import type { MailboxClient } from './client';
import { MailboxStore } from './store';

type Lifecycle = Pick<LoungeRuntime, 'subscribe' | 'isVisible'>;
type OpenUrl = (url: string) => Promise<void>;
type MailView = ReturnType<MailboxStore['snapshot']>;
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
  private lastVersion?: string;
  private lastDirectory?: string;
  private pending = false;
  private lastRead = -Infinity;

  constructor(readonly client: MailboxClient, cache?: MailboxCacheStorage) {
    this.store = new MailboxStore(client, async url => { await this.openUrl?.(url); }, cache, false);
  }

  private version(state: MailView) {
    return state.folderId.toUpperCase() === 'INBOX'
      ? this.client.inboxUnread.version(state.accountId, state.allInboxes) : undefined;
  }

  private get listVisible() {
    return !!this.openUrl && this.pageActive && (this.runtime?.isVisible() ?? true);
  }

  private statusChanged = () => {
    const state = this.store.snapshot();
    const directory = this.client.inboxUnread.directory;
    const version = this.version(state);
    // The first snapshot can race the initial directory load. Compare subsequent changes against
    // the last observed status, including changes received while a message or a dialog is open.
    if (this.lastDirectory === undefined) this.lastDirectory = directory;
    if (!this.lastVersion && version) this.lastVersion = version;
    this.pending = true;
    this.reconcile();
  };

  private reconcile() {
    const state = this.store.snapshot();
    if (!this.pending || occupied(state)) return;
    this.pending = false;
    const directory = this.client.inboxUnread.directory;
    const directoryChanged = directory !== this.lastDirectory;
    const version = this.version(state);
    const changed = version && this.lastVersion && version !== this.lastVersion;
    this.lastDirectory = directory;
    if (version) this.lastVersion = version;
    if (directoryChanged || state.error || !state.catalogLoaded) void this.store.refresh();
    else if (changed) void this.store.refreshMessages();
    else if (state.partialAccountIds.length) void this.store.retryInboxes();
  }

  private onEntry() {
    this.store.setListVisible(this.listVisible);
    const state = this.store.snapshot();
    if (occupied(state)) return;
    if (!state.catalogLoaded || state.error) void this.store.refresh();
    else if (!this.version(state) && Date.now() - this.lastRead >= this.client.inboxUnread.interval.snapshot() * 1000) {
      // Folders without a comparable cursor can be checked when the user returns to the view.
      void this.store.poll();
    }
  }

  start(runtime: Lifecycle) {
    this.runtime = runtime;
    let previous = this.store.snapshot();
    const stopSelection = this.store.subscribe(() => {
      const view = this.store.snapshot();
      const changed = view.query !== previous.query || view.folderId !== previous.folderId ||
        inboxKey(view) !== inboxKey(previous);
      const finished = occupied(previous) && !occupied(view);
      previous = view;
      if (view.busy) this.lastRead = Date.now();
      if (changed) this.lastVersion = this.version(view);
      if (finished) this.reconcile();
    });
    this.lastDirectory = this.client.inboxUnread.directory;
    const stopStatus = this.client.inboxUnread.subscribe(this.statusChanged);
    const unsubscribe = runtime.subscribe(() => {
      this.store.setListVisible(this.listVisible);
      if (this.listVisible) this.onEntry();
    });
    this.onEntry();
    return () => {
      stopStatus();
      stopSelection();
      unsubscribe();
      this.pending = false;
      this.lastRead = -Infinity;
      this.lastDirectory = undefined;
      this.lastVersion = undefined;
      this.runtime = undefined;
      this.store.dispose();
    };
  }

  enter(openUrl: OpenUrl) {
    this.openUrl = openUrl;
    this.onEntry();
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
    if (this.listVisible) this.onEntry();
  }
}

export function useMailboxSession(client: MailboxClient | undefined, cache?: MailboxCacheStorage,
  runtime: Lifecycle = browserLifecycle) {
  const mailbox = useMemo(() => client && new MailboxSession(client, cache), [client, cache]);
  useEffect(() => mailbox?.start(runtime), [mailbox, runtime]);
  return mailbox;
}
