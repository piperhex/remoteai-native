import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createDashboardLoader } from '../token-usage/dashboardLoader';
import { uiText } from '../localization/uiText';
import { antigravityError, type AntigravityAccount, type AntigravityTransport } from './antigravityAccounts';

type AccountDialog = { kind: 'login'; id?: string } | { kind: 'remove'; id: string };
export type AntigravityManagement = ReturnType<typeof useAntigravityAccounts>;

/** The same actions and active-account safeguards are used in menus and phone sheets. */
export function antigravityMenu(manager: AntigravityManagement,
  { id, active }: Pick<AntigravityAccount, 'id' | 'active'>, close?: () => void) {
  return [
    { key: 'refresh', label: uiText('client.officialAccounts.refresh'),
      onClick: () => { close?.(); void manager.perform('refresh', id); } },
    { key: 'login', label: uiText('client.officialAccounts.reauthorize'),
      onClick: () => { close?.(); manager.setDialog({ kind: 'login', id }); } },
    { key: 'remove', danger: true, disabled: active, label: uiText('client.officialAccounts.remove'),
      onClick: () => { close?.(); manager.setDialog({ kind: 'remove', id }); } },
  ];
}

export function useAntigravityAccounts(transport: AntigravityTransport, ready: boolean, revision?: unknown) {
  const [accounts, setAccounts] = useState<AntigravityAccount[]>([]);
  const [loading, setLoading] = useState(ready);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [dialog, setDialog] = useState<AccountDialog>();
  const [refreshKey, setRefreshKey] = useState(0);
  const requested = useRef(0);
  const reload = useCallback(() => { setRefreshKey(++requested.current); }, []);
  const scope = useRef(0);
  const writing = useRef(false);
  const confirmWrite = useRef<number | undefined>(undefined);
  const schedule = useMemo(() => createDashboardLoader(), [transport]);

  useLayoutEffect(() => {
    setAccounts([]); setDialog(undefined); setError(''); setActionError(''); setBusy(false);
    return () => { scope.current++; writing.current = false; confirmWrite.current = undefined; };
  }, [transport, ready]);

  useEffect(() => {
    setLoading(ready);
    if (!ready) return;
    let current = true;
    void schedule(async () => {
      if (!current) return;
      try {
        const items = await transport.request<AntigravityAccount[]>({ action: 'list' });
        if (current) { setAccounts(items); setError(''); }
      } catch (error) {
        if (current) setError(antigravityError(error));
      } finally {
        if (current) {
          setLoading(false);
          if (confirmWrite.current !== undefined && refreshKey >= confirmWrite.current) {
            confirmWrite.current = undefined;
            writing.current = false;
            setBusy(false);
          }
        }
      }
    }, true);
    return () => { current = false; };
  }, [transport, ready, revision, refreshKey, schedule]);

  const perform = useCallback(async (
    action: 'refresh' | 'delete' | 'activate' | 'deactivate', ids: string | string[],
  ) => {
    if (!ready || writing.current) return;
    const generation = scope.current;
    writing.current = true;
    setBusy(true); setActionError('');
    for (const id of typeof ids === 'string' ? [ids] : ids) {
      if (scope.current !== generation) return;
      try { await transport.request({ action, id }); }
      catch (error) { if (scope.current === generation) setActionError(antigravityError(error)); }
    }
    if (scope.current !== generation) return;
    // Do not accept another switch using stale action labels while the remote list is in flight.
    confirmWrite.current = requested.current + 1;
    reload();
  }, [ready, reload, transport]);
  return useMemo(() => ({
    accounts, loading, ready, error: actionError || error, busy, dialog, setDialog, perform, reload, transport,
    refreshAll: () => perform('refresh', accounts.map(account => account.id)),
  }), [accounts, loading, ready, actionError, error, busy, dialog, perform, reload, transport]);
}
