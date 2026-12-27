import { useCallback, useState } from 'react';

interface Registry<Host> {
  scope: string;
  hosts: Map<string, Host>;
  visited: Set<string>;
  requestedId?: string;
}

function emptyRegistry<Host>(scope: string): Registry<Host> {
  return { scope, hosts: new Map(), visited: new Set() };
}

/** Reuse each computer's authenticated transport independently of the visible chat. */
export function useSshHostRegistry<Host>(scope: string) {
  const [state, setState] = useState(() => emptyRegistry<Host>(scope));
  const current = state.scope === scope ? state : emptyRegistry<Host>(scope);
  if (current !== state) setState(current);
  const report = useCallback((id: string, host?: Host) => {
    setState(previous => {
      if (previous.scope !== scope) return previous;
      const hosts = new Map(previous.hosts);
      if (host) hosts.set(id, host);
      else hosts.delete(id);
      // A past request must not reopen a retained chat after an explicit disconnect.
      const requestedId = host && previous.requestedId === id ? undefined : previous.requestedId;
      return { ...previous, hosts, requestedId };
    });
  }, [scope]);
  return {
    report, get: (id: string) => current.hosts.get(id),
    // Only restore SSH panels on computers the user has explicitly chosen for SSH.
    visited: (id: string) => current.visited.has(id),
    request: (id: string) => setState(previous => {
      if (previous.scope !== scope) return previous;
      const visited = previous.visited.has(id) ? previous.visited : new Set(previous.visited).add(id);
      return { ...previous, visited, requestedId: previous.hosts.has(id) ? undefined : id };
    }),
    requestedId: current.requestedId,
  };
}
