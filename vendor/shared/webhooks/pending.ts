import { useEffect, useSyncExternalStore } from 'react';

export const INBOX_CHANGED = 'remoteai:webhook-message';
export const OPEN_INBOX = 'remoteai:open-webhook-inbox';
const RESYNC_MS = 60_000;
const BADGE_LIMIT = 99;

export const badgeCount = (count: number) => Math.min(count, BADGE_LIMIT);

/** Keep the shortcut and its fallback on Discover mutually exclusive, including when mail is pinned. */
export function inboxBadge(page: string, pinned: readonly string[], mail: number, webhooks: number) {
  if (page === 'webhooks') return badgeCount(webhooks);
  if (page === 'mailbox') return mail;
  if (page !== 'discovery' && page !== 'discover') return 0;
  const mailCount = pinned.includes('mailbox') ? 0 : mail;
  return pinned.includes('webhooks') || !webhooks ? mailCount : badgeCount(mailCount + webhooks);
}

/** Only the count is fetched outside the page. Scope this store to a single authenticated client. */
export function pendingStore(read: () => Promise<number>) {
  let value = 0;
  let started = 0;
  let applied = 0;
  let running = false;
  let queued = false;
  const listeners = new Set<() => void>();
  // A paginated inbox can arrive after a more recent push has already refreshed the menu.
  const begin = () => {
    const request = ++started;
    return (count: number) => {
      if (request <= applied) return;
      applied = request;
      if (value === count) return;
      value = count;
      listeners.forEach(listener => listener());
    };
  };
  const refresh = async (push = false) => {
    if (running) {
      if (push) queued = true;
      return;
    }
    running = true;
    const update = begin();
    try {
      update(await read());
    } catch { /* Keep the previous badge during reconnects or while the server is being upgraded. */ }
    finally {
      running = false;
      if (queued) {
        queued = false;
        void refresh();
      }
    }
  };
  return {
    refresh, begin, snapshot: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

const empty = () => 0;
const inactive = () => () => {};

export function useWebhookPending(store?: ReturnType<typeof pendingStore>) {
  const count = useSyncExternalStore(store?.subscribe ?? inactive, store?.snapshot ?? empty);
  useEffect(() => {
    if (!store) return;
    const changed = () => { void store.refresh(true); };
    const visible = () => { if (!document.hidden) void store.refresh(); };
    visible();
    const timer = window.setInterval(visible, RESYNC_MS);
    window.addEventListener(INBOX_CHANGED, changed);
    window.addEventListener('online', changed);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(INBOX_CHANGED, changed);
      window.removeEventListener('online', changed);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [store]);
  return count;
}
