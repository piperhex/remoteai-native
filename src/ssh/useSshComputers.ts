import { useEffect, useRef, useState } from 'react';
import type { MobileSshHost } from '../../vendor/shared/terminal/useSshDiscovery';
import { useSshHostRegistry } from '../../vendor/shared/terminal/useSshHostRegistry';
import { fetchRemoteDevices } from '../api/client';
import type { AuthSession, RemoteDevice } from '../types';

export function useSshComputers(session: AuthSession | null, devices: RemoteDevice[],
  setDevices: (devices: RemoteDevice[]) => void) {
  const scope = JSON.stringify([session?.baseUrl, session?.email]);
  const hosts = useSshHostRegistry<MobileSshHost>(scope);
  const pending = useRef<symbol | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setLoading(false);
    setError('');
    return () => { pending.current = undefined; };
  }, [session]);
  const refresh = async () => {
    if (!session || pending.current) return;
    const request = Symbol();
    pending.current = request;
    setLoading(true);
    setError('');
    try {
      const next = await fetchRemoteDevices(session, true);
      if (pending.current === request) setDevices(next);
    } catch {
      if (pending.current === request) setError('client.workspaceActions.couldNotLoadTheComputerListPleaseTryAgain');
    } finally {
      if (pending.current === request) {
        pending.current = undefined;
        setLoading(false);
      }
    }
  };
  return { ...hosts, scope, devices, refresh: { refresh, loading, error } };
}
