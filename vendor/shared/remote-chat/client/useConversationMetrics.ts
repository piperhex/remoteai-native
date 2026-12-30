import { useMemo, useSyncExternalStore } from 'react';
import { getGuiToolWatch } from '../toolUpdates';
import { sameToolSnapshot } from '../sameToolSnapshot';
import { CONVERSATION_METRICS_OPERATION, type ConversationMetrics, type ReadConversationMetrics }
  from '../conversationMetrics';

type Listener = (value: ConversationMetrics | null) => void;
interface Subscription {
  listeners: Set<Listener>;
  value: ConversationMetrics | null;
  stop?: () => void;
  reading?: Promise<void>;
  revision: number;
}

// The composer, settings and running list can all observe the same thread on the same host.
const hosts = new WeakMap<ReadConversationMetrics, Map<string, Subscription>>();

function observe(read: ReadConversationMetrics, id: string, listener: Listener) {
  const subscriptions = hosts.get(read) ?? new Map<string, Subscription>();
  hosts.set(read, subscriptions);
  const item: Subscription = subscriptions.get(id) ?? { listeners: new Set(), value: null, revision: 0 };
  subscriptions.set(id, item);
  const accept = (value: ConversationMetrics | null) => {
    if (subscriptions.get(id) !== item) return;
    item.revision++;
    // Even a repeated push supersedes an older fallback read.
    if (sameToolSnapshot(item.value, value)) return;
    item.value = value;
    for (const notify of item.listeners) notify(value);
  };
  const fallback = () => {
    if (item.reading || !item.listeners.size) return;
    const revision = item.revision;
    item.reading = read(id).then(value => {
      if (item.revision === revision) accept(value);
    }).catch(() => {
      if (item.revision === revision) accept(null);
    }).finally(() => {
      item.reading = undefined;
      if (!item.listeners.size && subscriptions.get(id) === item) subscriptions.delete(id);
    });
  };
  item.listeners.add(listener);
  listener(item.value);
  if (!item.stop) {
    const watch = getGuiToolWatch(read);
    item.stop = watch?.<ConversationMetrics>({ operation: CONVERSATION_METRICS_OPERATION, threadId: id },
      accept, fallback) ?? (() => {});
    if (!watch) fallback();
  }
  return () => {
    item.listeners.delete(listener);
    // React replaces subscriptions when list membership changes. Retain unchanged threads' samples.
    queueMicrotask(() => {
      if (item.listeners.size) return;
      item.stop?.();
      item.stop = undefined;
      item.value = null;
      if (!item.reading && subscriptions.get(id) === item) subscriptions.delete(id);
    });
  };
}

function metricsSelection(read: ReadConversationMetrics | undefined, ids: string[]) {
  let values = new Map<string, ConversationMetrics>();
  const subscriptions = read && hosts.get(read);
  for (const id of ids) {
    const value = subscriptions?.get(id)?.value;
    if (value) values.set(id, value);
  }
  return {
    snapshot: () => values,
    subscribe(notify: () => void) {
      if (!read) return () => {};
      const stops = ids.map(id => observe(read, id, value => {
        if ((values.get(id) ?? null) === value) return;
        values = new Map(values);
        if (value) values.set(id, value);
        else values.delete(id);
        notify();
      }));
      return () => stops.forEach(stop => stop());
    },
  };
}

export function useConversationMetricsForThreads(read: ReadConversationMetrics | undefined, threadIds: string[]) {
  const key = JSON.stringify([...new Set(threadIds)].sort());
  const selection = useMemo(() => metricsSelection(read, JSON.parse(key)), [read, key]);
  return useSyncExternalStore(selection.subscribe, selection.snapshot);
}

export function useConversationMetrics(read: ReadConversationMetrics | undefined, threadId: string | null, active: boolean) {
  const values = useConversationMetricsForThreads(read, active && threadId ? [threadId] : []);
  return threadId ? values.get(threadId) ?? null : null;
}
