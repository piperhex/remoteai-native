import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BrowserClient } from '../automation';
import type { BrowserExtension } from './model';
import { command } from './transfer';

const REFRESH_MS = 2000;

export function useExtensionActions(client: BrowserClient, entries: BrowserExtension[],
  page: { tabId?: string; url?: string; active: boolean; menuOpen?: boolean }) {
  const { tabId, url, active, menuOpen } = page;
  const [result, setResult] = useState<{ scope: object; actions: BrowserExtension[] }>();
  const scope = useMemo(() => ({ flight: undefined as Promise<BrowserExtension[]> | undefined, supported: true }),
    [client, entries, tabId, url, active]);
  const latest = useRef(scope); latest.current = scope;
  const read = useCallback(async () => {
    if (!active || !tabId || !entries.length || !scope.supported) return entries;
    if (!scope.flight) {
      scope.flight = command(client, { action: 'actions', tabId }).then(reply => {
        if (!reply.entries) { scope.supported = false; return entries; }
        const actions = reply.entries;
        if (latest.current === scope) setResult({ scope, actions });
        return actions;
      }).catch(() => entries).finally(() => { scope.flight = undefined; });
    }
    return scope.flight;
  }, [client, entries, tabId, active, scope]);
  useEffect(() => {
    if (!active || !tabId || !entries.some(entry => entry.enabled && (entry.pinned || menuOpen))) return;
    let disposed = false, timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (!document.hidden) await read();
      if (!disposed) timer = setTimeout(tick, REFRESH_MS);
    };
    void tick();
    return () => { disposed = true; clearTimeout(timer); };
  }, [active, entries, read, tabId, menuOpen]);
  const forClick = async (id: string) => {
    const fallback = entries.find(entry => entry.id === id);
    if (!tabId || !scope.supported) return fallback;
    const reply = await command(client, { action: 'actions', tabId, id }).catch(() => undefined);
    if (latest.current !== scope) return;
    return reply?.entries ? reply.entries.find(entry => entry.id === id) : fallback;
  };
  return { entries: result?.scope === scope ? result.actions : entries, forClick };
}
