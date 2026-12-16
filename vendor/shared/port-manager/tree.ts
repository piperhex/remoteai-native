import type { EndTarget, PortOwner, Protocol } from './protocol';

export type Filter = 'all' | Protocol;
export type BindingState = 'client.portManager.listening' | 'client.portManager.inUse' | 'client.portManager.bound';

export interface Binding {
  protocol: Protocol;
  state: BindingState;
  addresses: string[];
}

export interface PortProcess {
  port: number;
  pid: number;
  name: string;
  bindings: Binding[];
  target?: EndTarget;
}

export interface PortGroup {
  port: number;
  processes: PortProcess[];
  protocols: Protocol[];
}

function stateOf(row: PortOwner): BindingState {
  if (row.protocol === 'UDP') return 'client.portManager.bound';
  return row.listening ? 'client.portManager.listening' : 'client.portManager.inUse';
}

function matches(row: PortOwner, query: string) {
  return String(row.port).includes(query) || (row.pid > 0 && String(row.pid).includes(query))
    || row.name.toLowerCase().includes(query) || row.address.toLowerCase().includes(query);
}

function addBinding(process: PortProcess, row: PortOwner) {
  const state = stateOf(row);
  const binding = process.bindings.find(entry => entry.state === state);
  if (!binding) process.bindings.push({ protocol: row.protocol, state, addresses: [row.address] });
  else if (!binding.addresses.includes(row.address)) binding.addresses.push(row.address);
  if (row.token && row.pid > 1 && row.name && !process.target) {
    process.target = { port: row.port, pid: row.pid, token: row.token };
  }
}

/** A dual-stack process or a process using both protocols is still one child under its port. */
export function portTree(rows: PortOwner[], filter: Filter, search: string): PortGroup[] {
  const groups = new Map<number, Map<number, PortProcess>>();
  const query = search.trim().toLowerCase();
  for (const row of rows) {
    if (filter !== 'all' && filter !== row.protocol) continue;
    if (query && !matches(row, query)) continue;
    const { port, pid, name } = row;
    const children = groups.get(port) ?? new Map<number, PortProcess>();
    const process = children.get(pid) ?? { port, pid, name, bindings: [] };
    addBinding(process, row);
    children.set(pid, process);
    groups.set(port, children);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([port, children]) => {
    const processes = [...children.values()].sort((a, b) => a.pid - b.pid);
    const protocols = new Set(processes.flatMap(process => process.bindings.map(binding => binding.protocol)));
    return { port, processes, protocols: [...protocols].sort() };
  });
}
