import { useCallback, useEffect, useRef, useState } from 'react';
import { decodePetUsage, PET_USAGE_READ, type PetUsageSnapshot, type PetUsageSource } from './usage';
import { getGuiToolWatch } from '../remote-chat/toolUpdates';

interface UsageFlight {
  source: PetUsageSource;
  force: boolean;
  promise: Promise<PetUsageSnapshot>;
}

// Survives a quick disable/re-enable without retaining controllers after their requests settle.
const pendingReads = new WeakMap<PetUsageSource['read'], UsageFlight>();

export function petUsageVisible() { return !document.hidden && !document.fullscreenElement; }

function usageFlight(source: PetUsageSource, force: boolean): UsageFlight {
  const pending = pendingReads.get(source.read);
  if (pending) return pending;
  const promise = Promise.resolve().then(() => force ? source.refresh() : source.read());
  const flight = { source, force, promise };
  pendingReads.set(source.read, flight);
  const finish = () => { if (pendingReads.get(source.read) === flight) pendingReads.delete(source.read); };
  void promise.then(finish, finish);
  return flight;
}

export interface PetUsageState {
  snapshot: PetUsageSnapshot | null;
  loading: boolean;
  error: boolean;
  refresh: () => void;
  sourceName?: string;
  canRefresh: boolean;
}

export function usePetUsage(source: PetUsageSource | undefined, enabled: boolean): PetUsageState | undefined {
  const [state, setState] = useState<{ source: PetUsageSource; snapshot: PetUsageSnapshot | null;
    loading: boolean; error: boolean }>();
  const reader = useRef<(force: boolean) => void>();
  useEffect(() => {
    setState(undefined);
    if (!enabled || !source) return;
    let active = true;
    let running = false;
    let queued = false;
    let queuedForce = false;
    let revision = 0;
    const read = (force: boolean) => {
      if (!active || !petUsageVisible()) return;
      if (running) { queued = true; queuedForce ||= force; return; }
      running = true;
      setState(previous => ({ source, snapshot: previous?.source === source ? previous.snapshot : null,
        loading: true, error: false }));
      const token = revision;
      const flight = usageFlight(source, force);
      const needsReplacement = flight.source !== source || (force && !flight.force);
      if (needsReplacement) { queued = true; queuedForce ||= force; }
      void flight.promise.then(snapshot => {
        if (active && !needsReplacement && token === revision) setState({ source, snapshot, loading: false, error: false });
      }).catch(() => {
        if (active && !needsReplacement && token === revision) setState(previous => ({ source, snapshot: previous?.snapshot ?? null,
          loading: false, error: true }));
      }).finally(() => {
        running = false;
        if (queued) { const nextForce = queuedForce; queued = false; queuedForce = false; read(nextForce); }
      });
    };
    reader.current = read;
    const update = () => read(false);
    const watch = getGuiToolWatch(source.read);
    let stop: (() => void) | undefined;
    const resume = () => {
      if (!petUsageVisible()) { stop?.(); stop = undefined; return; }
      if (!watch) { update(); return; }
      stop ??= watch({ operation: PET_USAGE_READ }, value => {
        if (!active) return;
        revision++;
        try { setState({ source, snapshot: decodePetUsage(value), loading: false, error: false }); }
        catch { setState({ source, snapshot: null, loading: false, error: true }); }
      }, update);
    };
    resume();
    const unsubscribe = source.subscribe?.(update);
    document.addEventListener('visibilitychange', resume);
    document.addEventListener('fullscreenchange', resume);
    return () => {
      active = false;
      reader.current = undefined;
      stop?.();
      unsubscribe?.();
      document.removeEventListener('visibilitychange', resume);
      document.removeEventListener('fullscreenchange', resume);
    };
  }, [source, enabled]);
  const refresh = useCallback(() => reader.current?.(true), []);
  const current = state?.source === source ? state : undefined;
  return enabled ? { snapshot: current?.snapshot ?? null, loading: current?.loading ?? Boolean(source),
    error: current?.error ?? false, refresh, canRefresh: Boolean(source) } : undefined;
}
