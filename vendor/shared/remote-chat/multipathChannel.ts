import type { Channel, DirectTransport, PeerOptions } from './protocol';
import type { ConnectionEndpoints } from './connectionEndpoints';
import { ChannelBackpressureError } from './channelBackpressure';

const PROBE_MS = 1000;
const PATH_TIMEOUT_MS = 3000;
const MAX_ENVELOPE_CHARS = 100_000;
const LOW_LATENCY_MS = 30;
const MIN_SWITCH_GAIN_MS = 20;
const MIN_SWITCH_GAIN_RATIO = 0.2;
const SWITCH_SAMPLES = 3;
const MIN_SWITCH_INTERVAL_MS = 5000;
interface Path { channel: Channel; priority: number; pong?: number; probe: number; lastReply: number;
  rtt?: number; recent: number[]; transport: DirectTransport; pending: Map<number, number> }

function healthy(path: Path, now: number) {
  return path.channel.readyState === 'open' && path.pong !== undefined && now - path.pong < PATH_TIMEOUT_MS;
}

function freshWindow(path: Path, now: number) {
  return path.recent.length === SWITCH_SAMPLES && path.pong !== undefined && now - path.pong < PROBE_MS;
}

// A single delayed pong can inflate the smoothed RTT for several seconds. Require a gain
// even between the incumbent's best and the alternative's worst recent round trip.
function fasterPath(current: Path, paths: Path[], now: number) {
  if (!freshWindow(current, now)) return current;
  const baseline = Math.min(...current.recent);
  if (baseline <= LOW_LATENCY_MS) return current;
  let limit = baseline - Math.max(MIN_SWITCH_GAIN_MS, baseline * MIN_SWITCH_GAIN_RATIO);
  let best = current;
  for (const path of paths) {
    if (path === current || !freshWindow(path, now)) continue;
    const worst = Math.max(...path.recent);
    if (worst < limit) { best = path; limit = worst; }
  }
  return best;
}

function invalidate(path: Path) {
  path.pending.clear();
  path.pong = undefined;
  path.recent.length = 0;
}

/** Peers may select different outgoing paths; every incoming path carries the same authenticated chat protocol. */
export class MultipathChannel implements Channel {
  private readonly paths = new Set<Path>();
  private selected?: Path;
  private selectedAt = 0;
  private state = 'connecting';
  private readonly opened = new Set<() => void>();
  private readonly closed = new Set<() => void>();
  private readonly messages = new Set<(text: string, endpoints: ConnectionEndpoints) => void>();
  private readonly timer = setInterval(() => this.tick(), PROBE_MS);

  constructor(private readonly options: Pick<PeerOptions, 'stateChanged' | 'disconnected' | 'diagnostic'>) {}
  get readyState() { return this.state; }
  get directTransport() { return this.state === 'open' ? this.selected?.transport : undefined; }
  get nativeChatTarget() {
    const target = this.state === 'open' ? this.selected?.channel.nativeChatTarget : undefined;
    return target ? { ...target, envelopes: target.envelopes + 1 } : undefined;
  }
  get bufferedAmount() { return this.selected?.channel.bufferedAmount ?? 0; }
  get connectionEndpoints() { return this.state === 'open' ? this.selected?.channel.connectionEndpoints : undefined; }
  onOpen(callback: () => void) { this.opened.add(callback); }
  onClose(callback: () => void) { this.closed.add(callback); }
  onMessage(callback: (text: string, endpoints?: ConnectionEndpoints) => void) { this.messages.add(callback); }

  add(channel: Channel, priority: number, transport: Path['transport']) {
    if (this.state === 'closed') { channel.close(); return; }
    const path: Path = { channel, priority, transport, probe: 0, lastReply: 0, recent: [], pending: new Map() };
    this.paths.add(path);
    channel.onMessage((text, endpoints) => this.receive(path, text, endpoints));
    channel.onOpen(() => this.probe(path));
    channel.onClose(() => { this.paths.delete(path); this.choose(); });
    if (channel.readyState === 'open') this.probe(path);
  }

  /** Resolve simultaneous wins on different protocols before retiring a competing attempt. */
  select(transport: DirectTransport) {
    const now = Date.now();
    const candidate = [...this.paths].find(path => path.transport === transport && healthy(path, now));
    if (!candidate) return false;
    if (this.selected !== candidate) {
      this.selected = candidate;
      this.selectedAt = now;
      this.options.diagnostic?.('path-selected', { transport, rttMs: candidate.rtt });
    }
    return true;
  }

  /** Raw pongs can survive loss of authenticated traffic. The host holds a candidate for
   * both viewer windows so staggered discoveries cannot keep the peers on opposite paths. */
  tryAlternative(desktop: boolean) {
    const current = this.directTransport;
    const windowMs = desktop ? 2 * PATH_TIMEOUT_MS : PATH_TIMEOUT_MS;
    if (!current || Date.now() - this.selectedAt < windowMs) return;
    this.select(current === 'rtc' ? 'mesh' : 'rtc');
  }

  /** Some WebRTC adapters do not emit a close event when the local peer is disposed. */
  remove(transport: DirectTransport) {
    for (const path of this.paths) {
      if (path.transport !== transport) continue;
      this.paths.delete(path);
      path.channel.close();
    }
    this.choose();
  }

  private probe(path: Path) {
    if (path.channel.readyState !== 'open') { invalidate(path); return; }
    const sequence = ++path.probe;
    path.pending.set(sequence, Date.now());
    if (path.pending.size > 4) path.pending.delete(path.pending.keys().next().value!);
    this.write(path, ['ping', sequence]);
  }

  private write(path: Path, frame: unknown[]) {
    try { path.channel.send(JSON.stringify(frame)); }
    catch (error) {
      // A full send queue does not invalidate the last pong; the usual heartbeat timeout still applies.
      if (!(error instanceof ChannelBackpressureError)) invalidate(path);
    }
  }

  private pong(path: Path, sequence: number) {
    const sent = path.pending.get(sequence);
    if (sent === undefined) return;
    path.pending.delete(sequence);
    const now = Date.now();
    const measured = now - sent;
    if (sequence <= path.lastReply || measured < 0 || measured >= PATH_TIMEOUT_MS) return;
    if (sequence !== path.lastReply + 1 || !healthy(path, now)) path.recent.length = 0;
    path.lastReply = sequence;
    path.rtt = path.rtt === undefined ? measured : path.rtt * 0.75 + measured * 0.25;
    path.recent.push(measured);
    if (path.recent.length > SWITCH_SAMPLES) path.recent.shift();
    path.pong = now;
    this.choose();
  }

  private receive(path: Path, text: string, endpoints?: ConnectionEndpoints) {
    if (this.state === 'closed' || !this.paths.has(path)) return;
    try {
      if (text.length > MAX_ENVELOPE_CHARS) throw new Error('Invalid path packet');
      const frame: unknown = JSON.parse(text);
      if (!Array.isArray(frame) || frame.length !== 2) throw new Error('Invalid path frame');
      if (frame[0] === 'ping' && Number.isSafeInteger(frame[1])) this.write(path, ['pong', frame[1]]);
      else if (frame[0] === 'pong') this.pong(path, Number(frame[1]));
      else if (frame[0] === 'data' && typeof frame[1] === 'string') {
        // Incoming and outgoing paths may differ. Preserve the innermost source, even when unknown.
        const source = endpoints ?? path.channel.connectionEndpoints ?? {};
        this.messages.forEach(callback => callback(frame[1], source));
      }
    } catch { path.channel.close(); }
  }

  private choose() {
    if (this.state === 'closed') return;
    const now = Date.now();
    const previous = this.selected;
    this.selected = this.bestPath(now);
    if (previous !== this.selected) this.selectedAt = now;
    if (previous !== this.selected && this.selected) this.options.diagnostic?.('path-selected', {
      transport: this.selected.transport, rttMs: this.selected.rtt,
    });
    const state = this.selected ? 'open' : 'connecting';
    if (state === this.state) return;
    this.state = state;
    this.options.stateChanged?.(state === 'open' ? 'connected' : 'disconnected');
    if (state === 'open') this.opened.forEach(callback => callback());
    else this.options.disconnected();
  }

  private bestPath(now: number) {
    const paths = [...this.paths].filter(path => healthy(path, now)).sort((a, b) => a.priority - b.priority);
    const preferred = paths[0];
    const current = this.selected;
    if (!current || !paths.includes(current)) return preferred;
    // Resolve the initial protocol race only. Recovery and later upgrades use symmetric thresholds.
    if (current.probe === 1 && preferred.probe === 1 && preferred.priority < current.priority
      && preferred.recent[0] <= current.recent[0]) return preferred;
    if (paths.length < 2 || now - this.selectedAt < MIN_SWITCH_INTERVAL_MS) return current;
    return fasterPath(current, paths, now);
  }

  private tick() { this.paths.forEach(path => this.probe(path)); this.choose(); }

  send(text: string) {
    if (!this.selected || this.state !== 'open') throw new Error('Direct paths unavailable');
    this.selected.channel.send(JSON.stringify(['data', text]));
  }

  close() {
    if (this.state === 'closed') return;
    this.state = 'closed';
    clearInterval(this.timer);
    this.paths.forEach(path => path.channel.close());
    this.paths.clear();
    this.closed.forEach(callback => callback());
    this.opened.clear(); this.closed.clear(); this.messages.clear();
  }
}
