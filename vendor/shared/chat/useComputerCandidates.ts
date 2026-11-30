import { useEffect, useState } from 'react';
import type { LoadRemoteComputers, RemoteComputer } from '../conversation/computerReferences';

export function useComputerCandidates(options: {
  active: boolean; connected: boolean; load?: LoadRemoteComputers;
}) {
  const { active, connected, load } = options;
  const [result, setResult] = useState({ source: undefined as LoadRemoteComputers | undefined,
    items: [] as RemoteComputer[], loading: false, error: '' });
  useEffect(() => {
    if (!active || !connected || !load) return;
    let current = true;
    setResult({ source: load, items: [], loading: true, error: '' });
    void load().then(items => {
      if (current) setResult({ source: load, items, loading: false, error: '' });
    }).catch(() => {
      if (current) setResult({ source: load, items: [], loading: false,
        error: 'client.workspaceActions.couldNotLoadTheComputerListPleaseTryAgain' });
    });
    return () => { current = false; };
  }, [active, connected, load]);
  // Never offer a previous host's targets while a new host is connecting.
  const enabled = Boolean(active && connected && load);
  return enabled && result.source === load ? result : { items: [], loading: enabled, error: '' };
}
