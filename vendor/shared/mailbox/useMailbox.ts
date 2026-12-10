import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { MailboxClient } from './client';
import type { MailboxCacheStorage } from './cache';
import { MailboxStore } from './store';
import { mailFolderLabel } from './folderLabel';
import { useGuiLanguage } from '../localization/useGuiLanguage';

export function useMailbox(client: MailboxClient, openUrl: (url: string) => Promise<void>, cache?: MailboxCacheStorage) {
  // Browser navigation changes when a tab opens. The pending authorization belongs to the mailbox session.
  const opener = useRef(openUrl);
  useLayoutEffect(() => { opener.current = openUrl; }, [openUrl]);
  const store = useMemo(() => new MailboxStore(client, url => opener.current(url), cache), [client, cache]);
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const language = useGuiLanguage();
  const provider = state.accounts.find(account => account.id === state.accountId)?.provider;
  const folders = useMemo(() => state.folders.map(folder => ({
    ...folder, label: mailFolderLabel(folder, provider, language),
  })), [state.folders, provider, language]);
  useEffect(() => { void store.refresh(); return store.dispose; }, [store]);
  const { refresh, refreshMessages, cancelOpen, search, selectAccount, selectAllInboxes, retryInboxes, selectFolder, more, openMessage, closeMessage,
    clearError, connect, cancelOAuth, finishOAuth, disconnect, send, sendFrom } = store;
  return { ...state, folders, refresh, refreshMessages, cancelOpen, search, selectAccount, selectAllInboxes, retryInboxes, selectFolder, more,
    openMessage, closeMessage, clearError, connect, cancelOAuth, finishOAuth, disconnect, send, sendFrom,
    canOpenMessage: store.canOpenMessage, openConnectionUrl: openUrl };
}
export type MailboxState = ReturnType<typeof useMailbox>;
