import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { MailboxClient } from './client';
import { MailboxStore } from './store';

export function useMailbox(client: MailboxClient, openUrl: (url: string) => Promise<void>) {
  const store = useMemo(() => new MailboxStore(client, openUrl), [client, openUrl]);
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  useEffect(() => { void store.refresh(); return store.dispose; }, [store]);
  const { refresh, selectAccount, selectAllInboxes, retryInboxes, selectFolder, more, openMessage, closeMessage,
    clearError, connect, cancelOAuth, finishOAuth, disconnect, send, sendFrom } = store;
  return { ...state, refresh, selectAccount, selectAllInboxes, retryInboxes, selectFolder, more, openMessage,
    closeMessage, clearError, connect, cancelOAuth, finishOAuth, disconnect, send, sendFrom };
}
export type MailboxState = ReturnType<typeof useMailbox>;
