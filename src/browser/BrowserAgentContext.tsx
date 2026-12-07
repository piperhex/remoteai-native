import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import Storage from 'expo-sqlite/kv-store';
import { BrowserAgentProfiles } from './browserAgentProfiles';
import { DEFAULT_CLOUD_BASE_URL } from '../api/client';

const Context = createContext<BrowserAgentProfiles | undefined>(undefined);
const stores = new Map<string, BrowserAgentProfiles>();

function browserAgents(baseUrl: string) {
  const base = baseUrl.trim().replace(/\/+$/, '');
  let store = stores.get(base);
  if (!store) {
    store = new BrowserAgentProfiles(base, Storage);
    stores.set(base, store);
  }
  return store;
}

export function BrowserAgentProvider({ baseUrl = DEFAULT_CLOUD_BASE_URL, children }: {
  baseUrl?: string; children: ReactNode;
}) {
  const store = useMemo(() => browserAgents(baseUrl), [baseUrl]);
  return <Context.Provider value={store}>{children}</Context.Provider>;
}

export function useBrowserAgents() {
  const store = useContext(Context) ?? browserAgents(DEFAULT_CLOUD_BASE_URL);
  return { ...useSyncExternalStore(store.subscribe, store.snapshot), select: store.select, refresh: store.refresh };
}
