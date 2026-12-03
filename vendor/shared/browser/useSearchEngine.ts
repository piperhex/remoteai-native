import { useSyncExternalStore } from 'react';
import { SEARCH_ENGINE_KEY, SearchPreference } from './searchPreference';

let browserPreference: SearchPreference | undefined;
function preference() {
  if (!browserPreference) {
    let storage: Storage | undefined;
    try { storage = window.localStorage; } catch { /* Default remains available without browser storage. */ }
    browserPreference = new SearchPreference(storage);
    if (storage) window.addEventListener('storage', event => {
      if (event.storageArea === storage && (!event.key || event.key === SEARCH_ENGINE_KEY)) browserPreference?.refresh();
    });
  }
  return browserPreference;
}

export function useSearchEngine(store = preference()) {
  const state = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  return { ...state, select: store.select, add: store.add, remove: store.remove };
}
