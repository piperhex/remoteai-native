import { END_PORT_PROCESS, LIST_PORTS, type PortOwner } from '../port-manager/protocol';

function entry(port: number, pid: number, name: string, props: Partial<PortOwner> = {}): PortOwner {
  return {
    port, pid, name, protocol: 'TCP', address: '127.0.0.1', listening: true,
    token: pid.toString(16).padStart(64, '0'), ...props,
  };
}

/** Exercise the same multi-owner snapshot and conditional end operation on every platform. */
export function portFixture() {
  const udp = { protocol: 'UDP', listening: false, address: '0.0.0.0' } as const;
  let rows = [
    entry(53, 1236, 'dns.exe', { ...udp, token: null }),
    entry(3000, 9452, 'node.exe'),
    entry(3000, 9452, 'node.exe', { address: '::1' }),
    entry(3000, 12684, 'relay.exe', udp),
    entry(5432, 8816, 'postgres.exe'),
    entry(8080, 24780, 'dev-server.exe', { address: '0.0.0.0' }),
    entry(8080, 24780, 'dev-server.exe', udp),
    entry(8443, 18436, 'nginx.exe', { address: '::' }),
    entry(9229, 9452, 'node.exe', { listening: false }),
    ...Array.from({ length: 10 }, (_, i) => entry(10001 + i, 14764, 'worker.exe', { listening: false })),
    entry(65535, 25916, 'worker.exe', udp),
  ];
  return (input: Record<string, unknown>) => {
    if (input.operation === LIST_PORTS) return rows;
    if (input.operation !== END_PORT_PROCESS) throw new Error('Unexpected operation');
    const { port, pid, token } = input.target as Record<string, unknown>;
    if (!token || !rows.some(row => row.port === port && row.pid === pid && row.token === token)) {
      throw new Error('client.portManager.changed');
    }
    rows = rows.filter(row => row.pid !== pid);
    return null;
  };
}
