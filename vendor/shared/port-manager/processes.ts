import type { EndTarget, PortOwner, Protocol } from './protocol';

export type Filter = 'all' | Protocol;

export interface PortProcess {
  key: string;
  port: number;
  pid: number;
  name: string;
  protocol: Protocol;
  addresses: string[];
  state: 'client.portManager.listening' | 'client.portManager.inUse' | 'client.portManager.bound';
  target?: EndTarget;
}

function matches(row: PortOwner, query: string) {
  return String(row.port).includes(query) || (row.pid > 0 && String(row.pid).includes(query))
    || row.name.toLowerCase().includes(query) || row.address.toLowerCase().includes(query);
}

function processRow(key: string, row: PortOwner): PortProcess {
  const { port, pid, name, protocol } = row;
  const state = protocol === 'UDP' ? 'client.portManager.bound' : 'client.portManager.inUse';
  return { key, port, pid, name, protocol, addresses: [], state };
}

function addBinding(process: PortProcess, row: PortOwner) {
  if (!process.addresses.includes(row.address)) process.addresses.push(row.address);
  // Connections accepted by a TCP listener may share its port. Prefer the stable listening socket.
  const listener = row.protocol === 'TCP' && row.listening;
  if (listener) process.state = 'client.portManager.listening';
  if (row.token && row.pid > 1 && row.name && (!process.target || listener)) {
    process.target = { port: row.port, pid: row.pid, token: row.token };
  }
}

/** One row per process, port and protocol. Different owners can bind different interfaces on one port. */
export function portProcesses(rows: PortOwner[], filter: Filter, search: string) {
  const entries = new Map<string, PortProcess>();
  const ports = new Set<number>();
  const query = search.trim().toLowerCase();
  for (const row of rows) {
    if (filter !== 'all' && filter !== row.protocol) continue;
    if (query && !matches(row, query)) continue;
    const key = [row.port, row.protocol, row.pid].join('-');
    const entry = entries.get(key) ?? processRow(key, row);
    addBinding(entry, row);
    entries.set(key, entry);
    ports.add(row.port);
  }
  const processes = [...entries.values()].sort((a, b) =>
    a.port - b.port || a.protocol.localeCompare(b.protocol) || a.pid - b.pid);
  return { processes, portCount: ports.size };
}
