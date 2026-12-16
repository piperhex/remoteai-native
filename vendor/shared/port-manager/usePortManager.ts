import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MessageKey } from '@remoteai/i18n';
import { validateOwners, type PortClient, type PortOwner, type PortSource } from './protocol';
import { portTree, type Filter, type PortProcess } from './tree';

function endError(error: unknown) {
  const key = error instanceof Error ? error.message : error;
  if (key === 'client.portManager.denied' || key === 'client.portManager.changed') return key;
  return 'client.portManager.endFailed';
}

interface Notice {
  key: MessageKey;
  values?: { name: string; pid: number };
  error?: boolean;
}

function usePortSnapshot(client?: PortClient) {
  const [rows, setRows] = useState<PortOwner[]>([]);
  const [busy, setBusy] = useState<'read' | 'end'>();
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const [pending, setPending] = useState<PortProcess>();
  const session = useRef(0);
  const inFlight = useRef(false);

  const refresh = useCallback(async (process?: PortProcess) => {
    if (!client || inFlight.current || (process && !process.target)) return;
    const id = session.current;
    inFlight.current = true;
    setBusy(process ? 'end' : 'read');
    setNotice(undefined);
    setFailed(false);
    if (process?.target) {
      try {
        await client.end(process.target);
        if (session.current !== id) return;
        setNotice({ key: 'client.portManager.ended', values: { name: process.name, pid: process.pid } });
      } catch (error) {
        if (session.current !== id) return;
        setNotice({ key: endError(error), error: true });
      }
      setPending(undefined);
      setBusy('read');
    }
    try {
      const result = validateOwners(await client.list());
      if (session.current === id) setRows(result);
    } catch {
      if (session.current !== id) return;
      setRows([]);
      setFailed(true);
    } finally {
      if (session.current === id) { inFlight.current = false; setBusy(undefined); }
    }
  }, [client]);

  useEffect(() => {
    const id = ++session.current;
    inFlight.current = false;
    setRows([]);
    setFailed(false);
    setNotice(undefined);
    setPending(undefined);
    setBusy(client ? 'read' : undefined);
    // Skip the discarded first mount in Strict Mode.
    if (client) void Promise.resolve().then(() => { if (id === session.current) void refresh(); });
    return () => { session.current++; };
  }, [client, refresh]);

  return {
    rows, failed, busy, pending, notice,
    refresh: () => { if (!pending) void refresh(); },
    cancel: () => { if (!inFlight.current) setPending(undefined); },
    select: (process: PortProcess) => {
      if (client && process.target && !inFlight.current) setPending(process);
    },
    confirm: () => { if (pending) void refresh(pending); },
  };
}

export function usePortManager(source: PortSource) {
  const snapshot = usePortSnapshot(source.client);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [collapsed, setCollapsed] = useState(new Set<number>());
  const groups = useMemo(() => portTree(snapshot.rows, filter, query), [snapshot.rows, filter, query]);
  const expanded = (port: number) => !collapsed.has(port);
  const allOpen = groups.every(group => expanded(group.port));
  const toggle = (port: number) => setCollapsed(previous => {
    const next = new Set(previous);
    if (next.has(port)) next.delete(port);
    else next.add(port);
    return next;
  });
  let status: MessageKey | undefined = source.issue;
  if (!status && snapshot.failed) status = 'client.portManager.loadFailed';
  if (!status && !groups.length) {
    if (snapshot.busy) status = 'client.portManager.loading';
    else status = snapshot.rows.length ? 'client.portManager.noMatches' : 'client.portManager.empty';
  }
  return {
    ...snapshot, status, groups, query, filter, allOpen, expanded, toggle,
    canRefresh: !!source.client && !snapshot.busy && !snapshot.pending,
    search: (value: string) => { setQuery(value); setCollapsed(new Set()); },
    chooseFilter: (value: Filter) => { setFilter(value); setCollapsed(new Set()); },
    toggleAll: () => setCollapsed(allOpen ? new Set(groups.map(group => group.port)) : new Set()),
  };
}

export type PortManager = ReturnType<typeof usePortManager>;
