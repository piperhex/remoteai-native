import { useEffect, useSyncExternalStore } from 'react';
import { browserLoungeRuntime, type LoungeRuntime } from '../lounge/runtime';
import type { InboxUnread } from './inboxUnread';

const POLL_INTERVAL_MS = 30_000;
const empty = () => 0;
const unsubscribe = () => () => {};
const browserLifecycle = {
  isVisible: () => document.visibilityState !== 'hidden',
  subscribe: browserLoungeRuntime.subscribe,
};

export function useInboxUnread(inbox: InboxUnread | undefined,
  runtime: Pick<LoungeRuntime, 'subscribe' | 'isVisible'> = browserLifecycle) {
  const count = useSyncExternalStore(inbox?.subscribe ?? unsubscribe, inbox?.snapshot ?? empty);
  useEffect(() => {
    if (!inbox) return;
    void inbox.refresh();
    const refresh = () => { if (runtime.isVisible()) void inbox.refresh(); };
    const stop = runtime.subscribe(refresh);
    const timer = setInterval(() => { void inbox.refresh(); }, POLL_INTERVAL_MS);
    return () => { clearInterval(timer); stop(); };
  }, [inbox, runtime]);
  return count;
}
