import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { MailboxClient } from './client';
import type { MailboxCacheStorage } from './cache';
import { MailboxStore } from './store';
import { mailFolderLabel } from './folderLabel';
import { useGuiLanguage } from '../localization/useGuiLanguage';

export function useMailbox(client: MailboxClient, openUrl: (url: string) => Promise<void>, cache?: MailboxCacheStorage) {
  const store = useMemo(() => new MailboxStore(client, openUrl, cache), [client, openUrl, cache]);
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const language = useGuiLanguage();
  const provider = state.accounts.find(account => account.id === state.accountId)?.provider;
  const folders = useMemo(() => state.folders.map(folder => ({
    ...folder, label: mailFolderLabel(folder, provider, language),
  })), [state.folders, provider, language]);
  useEffect(() => { void store.refresh(); return store.dispose; }, [store]);
  const { refresh, search, selectAccount, selectAllInboxes, retryInboxes, selectFolder, more, openMessage, closeMessage,
    clearError, connect, cancelOAuth, finishOAuth, disconnect, send, sendFrom } = store;
  return { ...state, folders, refresh, search, selectAccount, selectAllInboxes, retryInboxes, selectFolder, more,
    openMessage, closeMessage, clearError, connect, cancelOAuth, finishOAuth, disconnect, send, sendFrom,
    canOpenMessage: store.canOpenMessage };
}
export type MailboxState = ReturnType<typeof useMailbox>;
