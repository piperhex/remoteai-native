import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { MailboxClient } from './client';
import type { MailboxCacheStorage } from './cache';
import { MailboxStore } from './store';

export function useMailbox(client: MailboxClient, openUrl: (url: string) => Promise<void>, cache?: MailboxCacheStorage) {
  const store = useMemo(() => new MailboxStore(client, openUrl, cache), [client, openUrl, cache]);
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  useEffect(() => { void store.refresh(); return store.dispose; }, [store]);
  const { refresh, search, selectAccount, selectAllInboxes, retryInboxes, selectFolder, more, openMessage, closeMessage,
    clearError, connect, cancelOAuth, finishOAuth, disconnect, send, sendFrom } = store;
  return { ...state, refresh, search, selectAccount, selectAllInboxes, retryInboxes, selectFolder, more, openMessage,
    closeMessage, clearError, connect, cancelOAuth, finishOAuth, disconnect, send, sendFrom,
    canOpenMessage: store.canOpenMessage };
}
export type MailboxState = ReturnType<typeof useMailbox>;
