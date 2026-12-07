import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import Storage from 'expo-sqlite/kv-store';
import { BrowserAgentProfiles } from './browserAgentProfiles';
import { DEFAULT_CLOUD_BASE_URL } from '../api/client';

const Context = createContext<BrowserAgentProfiles | undefined>(undefined);
let standalone: BrowserAgentProfiles | undefined;

export function BrowserAgentProvider({ baseUrl = DEFAULT_CLOUD_BASE_URL, children }: {
  baseUrl?: string; children: ReactNode;
}) {
  const store = useMemo(() => new BrowserAgentProfiles(baseUrl, Storage), [baseUrl]);
  return <Context.Provider value={store}>{children}</Context.Provider>;
}

export function useBrowserAgents() {
  const store = useContext(Context) ?? (standalone ??= new BrowserAgentProfiles(DEFAULT_CLOUD_BASE_URL, Storage));
  return { ...useSyncExternalStore(store.subscribe, store.snapshot), select: store.select, refresh: store.refresh };
}
