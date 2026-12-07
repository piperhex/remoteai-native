import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import Storage from 'expo-sqlite/kv-store';
import { BrowserAgentProfiles } from './browserAgentProfiles';
import { DEFAULT_CLOUD_BASE_URL } from '../api/client';
import { authorizedRequest } from '../api/adminSession';
import { isCurrentSession, onSessionChange } from '../api/sessionStore';
import type { AuthSession } from '../types';
import { useBrowserProfileNetwork } from './useBrowserProfileNetwork';

const Context = createContext<BrowserAgentProfiles | undefined>(undefined);
const Network = createContext({ ready: true, failed: false });
let fallback: BrowserAgentProfiles | undefined;
function anonymous() {
  return fallback ??= new BrowserAgentProfiles(DEFAULT_CLOUD_BASE_URL, Storage);
}

export function BrowserAgentProvider({ baseUrl = DEFAULT_CLOUD_BASE_URL, session, children }: {
  baseUrl?: string; session?: AuthSession; children: ReactNode;
}) {
  const store = useMemo(() => new BrowserAgentProfiles(baseUrl, Storage, session ? {
    owner: session.profile?.id || session.email, current: () => isCurrentSession(session),
    read: () => authorizedRequest(session, '/browser-profiles', { timeoutMs: 8000 }),
  } : undefined), [baseUrl, session]);
  useEffect(() => {
    if (!session) return;
    const check = () => { if (!isCurrentSession(session)) store.revoke(); };
    const unsubscribe = onSessionChange(check);
    check();
    void store.refresh();
    return unsubscribe;
  }, [session, store]);
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const network = useBrowserProfileNetwork(state.profiles.find(p => p.id === state.selected)?.environment?.proxy);
  return <Context.Provider value={store}><Network.Provider value={network}>{children}</Network.Provider></Context.Provider>;
}

export function useBrowserAgents() {
  const store = useContext(Context) ?? anonymous();
  return { ...useSyncExternalStore(store.subscribe, store.snapshot), network: useContext(Network),
    select: store.select, refresh: store.refresh };
}
