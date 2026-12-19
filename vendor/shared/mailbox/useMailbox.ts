import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { MailboxClient } from './client';
import type { MailboxCacheStorage } from './cache';
import { MailboxStore } from './store';
import { MailboxSession } from './useMailboxSession';
import { translateMessage } from '../localization/messages';
import { mailFolderLabel, mailFolderRole } from './folderLabel';
import { useGuiLanguage } from '../localization/useGuiLanguage';

export function useMailbox(client: MailboxClient | MailboxSession, openUrl: (url: string) => Promise<void>,
  cache?: MailboxCacheStorage, preloadList = true) {
  // Browser navigation changes when a tab opens. The pending authorization belongs to the mailbox session.
  const opener = useRef(openUrl);
  useLayoutEffect(() => { opener.current = openUrl; }, [openUrl]);
  const store = useMemo(() => client instanceof MailboxSession ? client.store
    : new MailboxStore(client, url => opener.current(url), cache, preloadList),
    [client, cache, preloadList]);
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const language = useGuiLanguage();
  const provider = state.accounts.find(account => account.id === state.accountId)?.provider;
  const folders = useMemo(() => {
    const numbers = new Intl.NumberFormat(language);
    return state.folders.map(folder => {
      const label = mailFolderLabel(folder, provider, language);
      const count = folder.total == null ? undefined : numbers.format(folder.total);
      const accessibleLabel = count === undefined ? label
        : [label, translateMessage(language, 'client.mail.messageCount', { count })].join(', ');
      return { ...folder, role: mailFolderRole(folder, provider), label, count, accessibleLabel };
    });
  }, [state.folders, provider, language]);
  useEffect(() => {
    if (client instanceof MailboxSession) client.setPageActive(preloadList);
  }, [client, preloadList]);
  useEffect(() => {
    if (client instanceof MailboxSession) return client.enter(url => opener.current(url));
    void store.refresh();
    return store.dispose;
  }, [client, store]);
  const { refresh, refreshMessages, cancelOpen, search, selectAccount, selectAllInboxes, retryInboxes, selectFolder,
    more, openMessage, closeMessage, clearError, connect, cancelOAuth, finishOAuth, disconnect, markAllRead, send, sendFrom } = store;
  const reachedEnd = state.messages.length > 0 && !state.next && !state.busy && !state.error &&
    !state.showingCached && !state.partialAccountIds.length;
  const paginationLabel = state.loadingMore ? 'client.mail.loadingMore' as const
    : state.busy && state.messages.length > 0 && !state.error ? 'client.projectBrowser.loading' as const
    : reachedEnd ? 'client.mail.noMore' as const : null;
  const mailbox = client instanceof MailboxSession ? client.client : client;
  const searchRecipients = state.features.recipientHistory ? mailbox.searchRecipients : undefined;
  const syncingInboxes = state.allInboxes && state.busy && !state.loadingMore && state.total === null &&
    state.messages.length > 0 && !state.error;
  const inboxNotice = state.partialAccountIds.length < state.accounts.length ? 'client.mail.partialInbox' as const
    : state.messages.length ? 'client.mail.showingCached' as const : 'client.mail.unavailable' as const;
  const folder = folders.find(item => item.id === state.folderId);
  const sentFolder = !state.allInboxes && (folder?.role === 'sent' ||
    (!folder?.role && /^sent(?: items| messages)?$/i.test(state.folderId)));
  return { ...state, interval: mailbox.inboxUnread.interval, searchRecipients, folders, sentFolder, paginationLabel,
    syncingInboxes, inboxNotice,
    refresh, refreshMessages, cancelOpen, search, selectAccount,
    selectAllInboxes, retryInboxes, selectFolder, more, openMessage, closeMessage, clearError, connect, cancelOAuth,
    finishOAuth, disconnect, markAllRead, send, sendFrom,
    setVisibleRange: store.setVisibleRange, canOpenMessage: store.canOpenMessage, openConnectionUrl: openUrl };
}
export type MailboxState = ReturnType<typeof useMailbox>;
