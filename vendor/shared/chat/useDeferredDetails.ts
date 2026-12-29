import { useEffect, useRef, useState } from 'react';
import { isItemFinished } from '../conversation/itemStatus';
import type { Item } from '../conversation/types';
import { getGuiToolWatch } from '../remote-chat/toolUpdates';

type Target = NonNullable<Item['detailsRef']>;
export type ToolDetailsLoader = (target: Target) => Promise<{ item: Item }> & { cancel?: () => void };
export type ProcessDetailsLoader = (target: NonNullable<Item['processRef']>) => Promise<{ items: Item[] }>;

export function useToolDetails(item: Item, load: ToolDetailsLoader, active: boolean, onLoad?: (item: Item) => void) {
  const target = item.detailsRef!;
  const [loaded, setLoaded] = useState<Item>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const pending = useRef<Promise<unknown>>();
  const report = useRef(onLoad);
  report.current = onLoad;
  useEffect(() => { setLoaded(undefined); }, [load]);
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let cancel: (() => void) | undefined;
    let stop: (() => void) | undefined;
    let released = false;
    const ids = { threadId: target.threadId, turnId: target.turnId, itemId: target.itemId };
    const display = (detail: Item) => {
      if (disposed) return;
      setLoaded(detail); setError(false);
      report.current?.(detail);
    };
    const readOnce = async () => {
      // Keep chunked CLI reads and legacy completion reads single-flight across retries.
      await pending.current;
      if (disposed) return;
      try {
        const request = load(ids);
        cancel = request.cancel;
        pending.current = request.catch(() => undefined);
        const result = await request;
        display(result.item);
      } catch {
        if (!disposed) setError(true);
      }
    };
    setError(false);
    const watch = !item.deferredBody && !item.cliDetailRevision && getGuiToolWatch(load);
    const release = () => { released = true; stop?.(); stop = undefined; };
    const fallback = () => {
      if (disposed || released) return;
      release();
      void readOnce();
    };
    if (watch) {
      try {
        stop = watch<{ item: Item }>({ operation: 'toolDetails', ...ids }, snapshot => {
          if (disposed || released) return;
          if (snapshot?.item?.id !== ids.itemId || snapshot.item.detailsRef) { fallback(); return; }
          display(snapshot.item);
          if (isItemFinished(snapshot.item.status)) release();
        }, fallback);
        if (released) release(); // A legacy transport can decline during registration.
      } catch { fallback(); }
    } else void readOnce();
    return () => { disposed = true; release(); cancel?.(); };
  }, [load, active, target.threadId, target.turnId, target.itemId, item.status, item.deferredBody,
    item.cliDetailRevision, attempt]);
  return { loaded, error, retry: () => retry(value => value + 1) };
}

const requests = new WeakMap<ProcessDetailsLoader, Map<string, Promise<Item[]>>>();

function read(load: ProcessDetailsLoader, target: NonNullable<Item['processRef']>) {
  const pending = requests.get(load) ?? new Map<string, Promise<Item[]>>();
  requests.set(load, pending);
  const key = JSON.stringify(target);
  const previous = pending.get(key);
  if (previous) return previous;
  const result = load(target).then(response => response.items).finally(() => pending.delete(key));
  pending.set(key, result);
  return result;
}

export function useProcessDetails(items: Item[], load: ProcessDetailsLoader, active: boolean) {
  const [loaded, setLoaded] = useState<Item[]>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const currentItems = useRef(items);
  currentItems.current = items;
  const key = JSON.stringify(items.map(item => item.processRef ?? item.id));
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    setError(false);
    setLoaded(undefined);
    void Promise.all(currentItems.current.map(item => item.processRef ? read(load, item.processRef) : [item]))
      .then(groups => { if (!disposed) setLoaded(groups.flat()); })
      .catch(() => { if (!disposed) setError(true); });
    return () => { disposed = true; };
    // Payload identity is the stable reference; history refreshes may recreate summary objects.
  }, [load, active, key, attempt]);
  return { loaded, error, retry: () => retry(value => value + 1) };
}
