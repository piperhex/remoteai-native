import { CONNECTION_ERRORS } from './connectionErrors';
import { connectionEndpoint, mdnsEndpoint, type ConnectionEndpoints } from './connectionEndpoints';
import type { ConnectionMode, DirectTransport } from './protocol';
import { formatPublicEndpoint, MAX_PUBLIC_ENDPOINTS, type PublicEndpoint } from './publicEndpoints';
import type { RelayIssue } from './relayUsage';

export const ATTEMPTS_PER_PATH = 50;
const LATENCY_REFRESH_MS = 3000;
export type AttemptPath = Extract<ConnectionMode, 'relay' | 'direct'>;
type AddressLabel = 'server' | 'local' | 'public' | 'remote' | 'localCandidate' | 'remoteCandidate';
type AttemptAddress = { label: AddressLabel; value: string };
type Outcome = 'connected' | 'switched' | 'interrupted' | 'timeout' | 'failed' | 'retry';
type RelayEvent = Outcome | RelayIssue | 'opening' | 'requesting' | 'offline' | 'denied' | 'limit';
type DirectEvent = Outcome | 'connecting' | 'negotiationFailed' | 'changed';
export type AddressAttempt =
  | { kind: 'found'; side: 'local' | 'remote'; address: PublicEndpoint }
  | { kind: 'checking' | 'unreachable'; endpoints: ConnectionEndpoints };

export interface ConnectionAttempt {
  readonly id: number;
  readonly at: number;
  readonly path: AttemptPath;
  readonly transport?: DirectTransport | 'websocket';
  readonly kind: DirectEvent | RelayEvent | AddressAttempt['kind'] | 'available';
  readonly addresses: readonly AttemptAddress[];
  readonly values?: { ms: number };
}
export interface DirectPathStatus {
  readonly id: 1 | 2;
  readonly transport?: DirectTransport | 'both';
  readonly state: 'connected' | 'connecting' | 'retry';
  readonly endpoints?: ConnectionEndpoints;
  readonly rttMs?: number;
}
export type AttemptSource = Pick<ConnectionAttempts, 'snapshot' | 'subscribe' | 'directTransport'>
  & Partial<Pick<ConnectionAttempts, 'directPaths'>>;

function address(label: AddressLabel, value?: PublicEndpoint): AttemptAddress[] {
  if (!value) return [];
  const endpoint = connectionEndpoint(value.host, value.port, value.protocol)
    ?? mdnsEndpoint(value.host, value.port, value.protocol);
  return endpoint ? [{ label, value: formatPublicEndpoint(endpoint) }] : [];
}

function pair(endpoints?: ConnectionEndpoints) {
  return [...address('local', endpoints?.local ?? endpoints?.localMdns), ...address('public', endpoints?.localPublic),
    ...address('remote', endpoints?.remote ?? endpoints?.remoteMdns)];
}

function serverAddress(socketUrl: string): AttemptAddress[] {
  try {
    const { protocol, hostname, port } = new URL(socketUrl);
    if (!hostname || (protocol !== 'wss:' && protocol !== 'ws:')) return [];
    const effectivePort = port || (protocol === 'wss:' ? '443' : '80');
    return [{ label: 'server', value: `${protocol}//${hostname}:${effectivePort}` }];
  } catch { return []; }
}

const relayErrors = new Map<string, RelayEvent>([
  [CONNECTION_ERRORS.timeout, 'timeout'], [CONNECTION_ERRORS.server, 'unavailable'],
  [CONNECTION_ERRORS.unavailable, 'offline'], [CONNECTION_ERRORS.interrupted, 'interrupted'],
  [CONNECTION_ERRORS.authorization, 'denied'], [CONNECTION_ERRORS.expired, 'denied'],
  [CONNECTION_ERRORS.limit, 'limit'],
]);

/** One in-memory history per shared session. Never pass these addresses to diagnostics or the wire. */
export class ConnectionAttempts {
  private readonly listeners = new Set<() => void>();
  private entries: readonly ConnectionAttempt[] = [];
  private sequence = 0;
  private server: AttemptAddress[] = [];
  private current: AttemptAddress[] = [];
  private currentTransport?: DirectTransport;
  private candidates: AttemptAddress[] = [];
  private selected?: AttemptPath;
  private livePaths: readonly DirectPathStatus[] = [];
  private publishedAt = 0;

  snapshot = () => this.entries;
  directPaths = () => this.livePaths;
  setDirectPaths(paths: readonly DirectPathStatus[]) {
    // Refresh transit times as a pair. Frequent separate accessibility announcements disrupt reading.
    const now = Date.now();
    const unchanged = paths.length === this.livePaths.length && paths.every((path, index) => {
      const previous = this.livePaths[index];
      return path.id === previous.id && path.state === previous.state && path.transport === previous.transport
        && JSON.stringify(path.endpoints) === JSON.stringify(previous.endpoints);
    });
    if (unchanged && (now - this.publishedAt < LATENCY_REFRESH_MS
      || paths.every((path, index) => path.rttMs === this.livePaths[index].rttMs))) return;
    this.livePaths = paths;
    this.publishedAt = now;
    this.notify();
  }
  // Background attempts can outlive or evict the entry for the selected route.
  directTransport = () => this.selected === 'direct' ? this.currentTransport : undefined;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private record(entry: Omit<ConnectionAttempt, 'id' | 'at'>) {
    // A burst of failed address checks must not evict the other route's history.
    let remaining = ATTEMPTS_PER_PATH - 1;
    const retained = this.entries.filter(item => item.path !== entry.path || remaining-- > 0);
    this.entries = [{ ...entry, id: ++this.sequence, at: Date.now() }, ...retained];
    this.notify();
  }

  private notify() {
    for (const listener of this.listeners) {
      try { listener(); } catch { /* A view must not interrupt the transport. */ }
    }
  }

  // Authorization can fail before a new socket is attempted. Do not blame the previous server.
  resetRelayAddress() { this.server = []; }

  openRelay(url: string) {
    const retry = this.entries.some(entry => entry.path === 'relay');
    this.server = serverAddress(url);
    this.relay(retry ? 'retry' : 'opening');
  }

  relay(kind: RelayEvent) {
    this.record({ path: 'relay', transport: 'websocket', kind, addresses: this.server });
  }

  relayFailed(message: string) {
    if (!this.server.length) return;
    const last = this.entries.find(item => item.path === 'relay');
    if (last?.kind === 'timeout' && message === CONNECTION_ERRORS.network) return;
    this.relay(relayErrors.get(message) ?? 'failed');
  }

  beginDirect(retry = false, transport: DirectTransport = 'rtc') {
    // A new attempt on one transport must not reset the selected route or another transport's candidates.
    if (transport === 'rtc') this.candidates = [];
    this.record({ path: 'direct', transport, kind: retry ? 'retry' : 'connecting', addresses: [] });
  }

  direct(kind: 'timeout' | 'negotiationFailed', transport: DirectTransport = 'rtc') {
    const selected = this.selected === 'direct' && this.currentTransport === transport;
    const candidates = transport === 'rtc' ? this.candidates : [];
    const addresses = selected && this.current.length ? this.current : candidates;
    this.record({ path: 'direct', transport, kind, addresses });
  }

  private selectedDirect(kind: 'connected' | 'switched' | 'interrupted' | 'changed') {
    this.record({ path: 'direct', transport: this.currentTransport, kind, addresses: this.current });
  }

  addressAttempt = (attempt: AddressAttempt) => {
    const { kind } = attempt;
    if (kind === 'found') {
      const [candidate] = address(attempt.side === 'local' ? 'localCandidate' : 'remoteCandidate', attempt.address);
      if (!candidate) return;
      const seen = this.candidates.filter(item => item.label === candidate.label);
      if (seen.length >= MAX_PUBLIC_ENDPOINTS || seen.some(item => item.value === candidate.value)) return;
      this.candidates = [...this.candidates, candidate];
      this.record({ path: 'direct', transport: 'rtc', kind, addresses: [candidate] });
    } else {
      const addresses = pair(attempt.endpoints);
      if (addresses.length) this.record({ path: 'direct', transport: 'rtc', kind, addresses });
    }
  };

  available(path: AttemptPath, ms: number, endpoints?: ConnectionEndpoints, transport?: DirectTransport) {
    this.record({ path, kind: 'available', transport: path === 'relay' ? 'websocket' : transport,
      addresses: path === 'relay' ? this.server : pair(endpoints),
      values: { ms: Math.max(0, Math.round(ms)) } });
  }

  mode(mode: ConnectionMode, endpoints?: ConnectionEndpoints, transport?: DirectTransport) {
    const previous = this.selected;
    if (mode === previous) return;
    this.selected = mode === 'relay' || mode === 'direct' ? mode : undefined;
    if (previous === 'direct') this.selectedDirect('interrupted');
    if (previous === 'relay' && mode === 'offline') {
      const last = this.entries.find(entry => entry.path === 'relay');
      if (last && ['connected', 'switched', 'available'].includes(last.kind)) this.relay('interrupted');
    }
    if (!this.selected) return;
    const kind = previous ? 'switched' : 'connected';
    if (this.selected === 'relay') this.relay(kind);
    else {
      this.currentTransport = transport;
      this.current = pair(endpoints);
      this.selectedDirect(kind);
    }
  }

  directEndpoints(endpoints?: ConnectionEndpoints, transport = this.currentTransport) {
    if (this.selected !== 'direct') return;
    const switched = transport !== this.currentTransport;
    const next = pair(endpoints);
    if (!switched && (!next.length || JSON.stringify(next) === JSON.stringify(this.current))) return;
    this.currentTransport = transport;
    this.current = next;
    this.selectedDirect(switched ? 'switched' : 'changed');
  }
}
