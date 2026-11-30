import type { DocumentsSnapshot } from './documents';

export const NATIVE_SNAPSHOT_INTERVAL_MS = 500;
export interface NativeSnapshot {
  type: 'snapshot'; cwd: string; id: number; snapshot: DocumentsSnapshot;
}

/** Retain the newest checkpoint while the native bridge is busy, without queuing serialized copies. */
export function createNativeSnapshots(cwd: string, send: (message: NativeSnapshot) => void) {
  let latest: DocumentsSnapshot | undefined;
  let observed: DocumentsSnapshot | undefined;
  let inFlight: number | undefined;
  let sequence = 0;
  let sentAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const flush = () => {
    if (disposed || inFlight !== undefined || !latest || timer !== undefined) return;
    const delay = NATIVE_SNAPSHOT_INTERVAL_MS - (Date.now() - sentAt);
    if (delay > 0) {
      timer = setTimeout(() => { timer = undefined; flush(); }, delay);
      return;
    }
    const snapshot = latest;
    latest = undefined;
    inFlight = ++sequence;
    sentAt = Date.now();
    send({ type: 'snapshot', cwd, id: inFlight, snapshot });
  };
  return {
    publish: (snapshot: DocumentsSnapshot) => {
      if (disposed || snapshot === observed) return;
      observed = latest = snapshot;
      flush();
    },
    acknowledge: (id: number) => {
      if (id !== inFlight) return;
      inFlight = undefined;
      flush();
    },
    dispose: () => {
      disposed = true;
      clearTimeout(timer);
      timer = latest = observed = inFlight = undefined;
    },
  };
}
