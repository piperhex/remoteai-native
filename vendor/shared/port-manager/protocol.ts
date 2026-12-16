import type { ChatComputer } from '../remote-chat/devices';

export const LIST_PORTS = 'guiPortList';
export const END_PORT_PROCESS = 'guiPortProcessEnd';
export const protocols = ['TCP', 'UDP'] as const;
export type Protocol = typeof protocols[number];
export interface PortOwner {
  port: number;
  pid: number;
  name: string;
  protocol: Protocol;
  address: string;
  listening: boolean;
  token: string | null;
}

export interface EndTarget { port: number; pid: number; token: string }
export interface PortClient {
  list: () => Promise<PortOwner[]>;
  end: (target: EndTarget) => Promise<void>;
}

type Issue = 'client.portManager.choose' | 'client.portManager.offline' | 'client.portManager.connecting'
  | 'client.portManager.update';
export type PortSource = { client: PortClient; issue?: never } | { client?: never; issue: Issue };
interface Connection { ready: boolean; portManagerSupported?: boolean; connectionIssue?: string }

export function remotePortSource(device?: ChatComputer, state?: Connection, client?: PortClient): PortSource {
  if (!device) return { issue: 'client.portManager.choose' };
  if (!device.online || (!state?.ready && state?.connectionIssue)) return { issue: 'client.portManager.offline' };
  if (!state?.ready || !client) return { issue: 'client.portManager.connecting' };
  return state.portManagerSupported ? { client } : { issue: 'client.portManager.update' };
}

/** Use only the selected computer's authenticated session. A missing capability has no local fallback. */
export function remotePortClient(request: <T>(body: object) => Promise<T>): PortClient {
  return {
    list: () => request({ operation: LIST_PORTS }),
    end: target => request({ operation: END_PORT_PROCESS, target }),
  };
}

function validOwner(value: unknown): value is PortOwner {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<PortOwner>;
  return typeof row.port === 'number' && Number.isInteger(row.port) && row.port > 0 && row.port <= 65535
    && typeof row.pid === 'number' && Number.isInteger(row.pid) && row.pid >= 0 && row.pid <= 0xffffffff
    && (row.protocol === 'TCP' || row.protocol === 'UDP') && typeof row.listening === 'boolean'
    && typeof row.name === 'string' && typeof row.address === 'string'
    && (row.token === null || (typeof row.token === 'string' && /^[a-f0-9]{64}$/.test(row.token)));
}

export function validateOwners(value: unknown): PortOwner[] {
  if (!Array.isArray(value) || !value.every(validOwner)) throw new Error('client.portManager.loadFailed');
  return value;
}
