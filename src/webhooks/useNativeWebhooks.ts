import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { AuthSession } from '../types';
import { createWebhookSession } from './session';

const empty = () => 0;
const inactive = () => () => {};

export function useNativeWebhooks(session: AuthSession | null) {
  const inbox = useMemo(() => session ? createWebhookSession(session) : undefined, [session]);
  const store = inbox?.client.pending;
  const count = useSyncExternalStore(store?.subscribe ?? inactive, store?.snapshot ?? empty);
  useEffect(() => {
    if (!store) return;
    if (AppState.currentState === 'active') void store.refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void store.refresh();
    });
    return () => subscription.remove();
  }, [store]);
  return { inbox, count };
}
