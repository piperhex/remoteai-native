import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToolSnapshot } from './useToolSnapshot';

export const gitErrorText = (error: unknown) => typeof error === 'string' ? error
  : error instanceof Error ? error.message : '无法读取 Git 信息，请稍后重试。';

/** Background reads share a gate with actions; a click waits for the read instead of being discarded. */
export function useGitRequests({ scope, enabled, load, subscribe }: {
  scope: object; enabled: boolean; load: () => Promise<void>; subscribe?: (
    apply: (update: () => void) => void, fallback: () => void,
  ) => () => void;
}) {
  const gate = useMemo<{ background?: Promise<void>; busy: boolean; stale?: boolean }>(
    () => ({ busy: false }), [scope]);
  const current = useRef(gate);
  const available = useRef(enabled);
  current.current = gate; available.current = enabled;
  const [busy, setBusy] = useState(false);
  const [revision, renew] = useState(0);
  const settled = useCallback(() => {
    if (!gate.stale || gate.busy || gate.background || current.current !== gate) return;
    // An intermediate snapshot might precede the write. Re-subscribe for the settled workspace once.
    gate.stale = false;
    if (available.current) renew(value => value + 1);
  }, [gate]);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useToolSnapshot('');
  const [notice, setNotice] = useState('');
  const run = useCallback(async (action: () => Promise<void>, options?: { waitForBackground?: boolean }) => {
    if (gate.busy || !available.current || current.current !== gate) return;
    gate.busy = true; setBusy(true); setError(''); setNotice('');
    try {
      // Independent reads fence their own results; mutations still wait for the workspace snapshot.
      if (options?.waitForBackground !== false) await gate.background;
      if (available.current && current.current === gate) await action();
    } catch (error) { if (current.current === gate) setError(gitErrorText(error)); }
    finally { gate.busy = false; if (current.current === gate) setBusy(false); settled(); }
  }, [gate, settled]);
  const read = useCallback(() => {
    if (gate.busy || gate.background || !available.current || current.current !== gate) return;
    gate.background = load().then(() => {
      if (current.current === gate) setLoadError('');
    }).catch(error => {
      if (current.current === gate) setLoadError(gitErrorText(error));
    }).finally(() => { gate.background = undefined; settled(); });
  }, [gate, load, settled, setLoadError]);
  useEffect(() => {
    current.current = gate;
    setBusy(false); setError(''); setLoadError(''); setNotice('');
    return () => { current.current = { busy: false }; };
  }, [gate, setLoadError]);
  useEffect(() => {
    if (!enabled) return;
    if (!subscribe) { read(); return; }
    let active = true;
    const stop = subscribe(update => {
      if (!active || current.current !== gate) return;
      if (gate.busy) { gate.stale = true; return; }
      const accept = () => {
        if (!active || current.current !== gate) return;
        if (gate.busy) { gate.stale = true; return; }
        update(); setLoadError('');
      };
      if (gate.background) void gate.background.then(accept);
      else accept();
    }, () => { if (active) read(); });
    return () => { active = false; stop(); };
  }, [enabled, read, gate, subscribe, revision, setLoadError]);
  const refresh = useCallback(() => run(async () => { setLoadError(''); await load(); }), [run, load, setLoadError]);
  const clearActionError = useCallback(() => setError(''), []);
  return { busy, error: error || loadError, notice, setNotice, run, refresh, clearActionError };
}
