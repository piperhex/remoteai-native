import type { BinaryChannel } from './bulkTransport';
import type { ConnectionEndpoints } from './connectionEndpoints';
import type { DirectPathStatus } from './connectionAttempts';
import type { ConnectionDiagnostic } from './diagnostics';
import { HotPeer, type RecoverySignal } from './hotPeer';
import { probeExpired } from './linkHealth';
import type { LinkOptions } from './linkOptions';
import type { NativePackets } from './nativePackets';
import { PeerEndpointObservation, type RouteSnapshot } from './peerEndpointObservation';
import { getChatPolicy } from './policy';
import type { Channel, DirectTransport } from './protocol';

const BATCH_BYTES = 48 * 1024;
const SECOND_MS = 1000;

export class DirectLane {
  readonly observation = new PeerEndpointObservation();
  channel?: Channel;
  peer?: HotPeer;
  lastPong?: number;
  lastId = 0;
  rtt?: number;
  round = 0;
  retrying = false;
  private lastTransport?: DirectTransport;

  constructor(readonly id: 1 | 2) {}
  get open() { return this.channel?.readyState === 'open'; }
  get healthy() { return this.open && this.lastPong !== undefined && !probeExpired('direct', this.lastPong); }

  reset() {
    this.observation.clear();
    this.lastPong = this.rtt = undefined;
  }

  confirm(probe: { route?: RouteSnapshot; at: number }, id: number, endpoint: unknown) {
    if (id <= this.lastId || !this.open || !probe.route || probe.route.channel !== this.channel
      || probe.route.transport !== this.channel?.directTransport) return false;
    this.lastId = id;
    this.lastPong = Date.now();
    this.lastTransport = this.channel?.directTransport;
    this.rtt = Math.round((this.rtt ?? this.lastPong - probe.at) * 0.75 + (this.lastPong - probe.at) * 0.25);
    this.observation.confirm({ channel: this.channel, route: probe.route, id, endpoint });
    return true;
  }

  retry(round = this.round + 1) {
    if (!this.peer || round <= this.round) return;
    this.round = round;
    this.retrying = true;
    this.peer.retryBoth();
  }

  status(preferred: DirectTransport): DirectPathStatus {
    if (this.retrying && !this.healthy && this.peer?.tryingBoth) {
      return { id: this.id, transport: 'both', state: 'retry' };
    }
    const transport = this.channel?.directTransport ?? this.lastTransport ?? preferred;
    if (!this.healthy) return { id: this.id, transport, state: this.retrying ? 'retry' : 'connecting' };
    return { id: this.id, state: 'connected', transport, rttMs: this.rtt,
      endpoints: this.observation.read(this.channel) };
  }
}

interface Events {
  diagnostic: ConnectionDiagnostic;
  signal: (value: RecoverySignal & { lane?: 'parallel' }) => void;
  probe: (lane: DirectLane) => void;
  receive: (payload: string, lane: DirectLane, endpoints?: ConnectionEndpoints) => void;
  lost: (lane: DirectLane) => void;
  bulk?: (channel: BinaryChannel, source: 'rtc' | 'native', secondary: boolean) => void;
  routes: (first?: DirectTransport, second?: DirectTransport) => void;
}

/** Two independent ICE generations / native networks share one authenticated delivery window.
 * Only the viewer proposes a protocol. The host echoes it before a second offer can be sent.
 */
export class DirectPool {
  readonly first = new DirectLane(1);
  readonly second = new DirectLane(2);
  private preferred?: DirectTransport;
  private closed = false;
  private started = 0;
  private expiresAt?: number;
  private lastSent?: DirectLane;

  constructor(private readonly options: LinkOptions, private readonly events: Events) {}

  start() { this.startLane(this.first); }
  get nativeSyncHandle() { return this.first.peer?.nativeSyncHandle; }
  offer() { return this.first.peer!.offer(); }
  openNativeMedia(viewId: string) { return this.first.peer!.openNativeMedia(viewId); }

  private startLane(lane: DirectLane, preferred?: DirectTransport) {
    const secondary = lane === this.second;
    const config = this.options.nativeTraversal;
    const nativeTraversal = config && this.expiresAt ? { ...config, expiresAt: this.expiresAt } : config;
    lane.peer = new HotPeer({ ...this.options, nativeTraversal, secondary, preferred,
      diagnostic: this.events.diagnostic,
      signal: value => this.events.signal(secondary ? { ...value, lane: 'parallel' } : value),
      channel: channel => this.attach(lane, channel),
      disconnected: () => this.lost(lane),
      bulkChannel: this.events.bulk && ((channel, source) => this.events.bulk!(channel, source ?? 'rtc', secondary)),
    });
    if (secondary && !this.options.desktop) void lane.peer.offer();
  }

  private attach(lane: DirectLane, channel: Channel) {
    if (this.closed) { channel.close(); return; }
    const previous = lane.channel;
    lane.channel = channel;
    lane.reset();
    previous?.close();
    channel.onOpen(() => { if (!this.closed && lane.channel === channel) this.events.probe(lane); });
    channel.onClose(() => { if (lane.channel === channel) this.lost(lane); });
    channel.onMessage((text, endpoints) => {
      if (this.closed || lane.channel !== channel) return;
      this.events.receive(text, lane, endpoints ?? channel.connectionEndpoints);
    });
    if (lane.open) this.events.probe(lane);
  }

  accept(signal: RecoverySignal) {
    if (this.closed) return;
    if (!('lane' in signal)) this.first.peer?.accept(signal);
    else if (signal.lane === 'parallel') this.second.peer?.accept(signal);
  }

  capabilities(lane?: DirectLane) {
    if (this.options.sharedBulk === false || this.options.parallelP2p === false) return {};
    const { first, second } = this;
    return { dualP2pV1: this.preferred ?? true,
      dualP2pRetry: first.round || second.round ? [first.round, second.round] : undefined,
      dualP2pRoute: !this.options.desktop && lane?.round && lane.healthy ? lane.channel?.directTransport : undefined };
  }

  /** Called only for authenticated heartbeats. A signal alone can never allocate an extra peer. */
  negotiate(frame: Record<string, unknown>, lane?: DirectLane) {
    if (this.closed || this.options.parallelP2p === false || this.options.sharedBulk === false) return;
    if (this.second.peer) {
      this.negotiateRetry(frame, lane);
      return;
    }
    const agreed = frame.dualP2pV1;
    if (agreed === true) {
      if (!this.options.desktop && lane === this.first && lane.healthy) this.propose(lane);
      return;
    }
    if ((agreed !== 'rtc' && agreed !== 'mesh') || !this.allowed(agreed)) return;
    // A host commits only on a live direct exchange. Its authenticated echo may also arrive
    // over standby after the first lane has gone away. Keep both peers on the same second protocol.
    if (this.options.desktop) {
      if (lane !== this.first || !lane.open || !lane.peer?.prefer(agreed)) return;
    } else {
      if (!this.preferred) return;
      if (!this.first.open || !this.first.peer?.prefer(agreed)) this.first.retry();
    }
    this.preferred = agreed;
    this.started = Date.now();
    this.startLane(this.second, agreed);
    this.publish();
    this.negotiateRetry(frame, lane);
  }

  private propose(lane: DirectLane) {
    const transport = lane.channel?.directTransport;
    if (!transport || transport === this.preferred || !this.allowed(transport)) return;
    this.preferred = transport;
    this.events.probe(lane);
  }

  private allowed(transport: DirectTransport) {
    if (transport === 'rtc') return this.options.directPaths?.webRtc !== false;
    return this.options.directPaths?.easyTier !== false
      && !!this.options.nativeTraversal && !!this.options.createNativePath;
  }

  /** Retry only failed lanes. A delayed heartbeat cannot reopen a race that already finished. */
  private negotiateRetry(frame: Record<string, unknown>, lane?: DirectLane) {
    const rounds = frame.dualP2pRetry;
    if (!Array.isArray(rounds) || rounds.length !== 2) return;
    for (const path of [this.first, this.second]) {
      const round = rounds[path.id - 1];
      if (round === path.round + 1) path.retry(round);
    }
    if (!lane?.retrying || !lane.healthy || rounds[lane.id - 1] !== lane.round) return;
    const winner = this.options.desktop ? frame.dualP2pRoute : lane.channel?.directTransport;
    if ((winner === 'rtc' || winner === 'mesh') && lane.peer?.prefer(winner)) lane.retrying = false;
  }

  lost(lane: DirectLane) {
    if (this.closed) return;
    const confirmed = lane.lastPong !== undefined;
    if (!confirmed && (!this.second.peer || lane.retrying || !lane.peer)) return;
    lane.reset();
    if (this.second.peer && !lane.retrying) lane.retry();
    this.publish();
    if (confirmed) this.events.lost(lane);
  }

  publish() {
    if (!this.preferred || !this.second.peer || this.closed) return;
    const { first, second } = this;
    this.events.routes(first.healthy ? first.channel?.directTransport : undefined,
      second.healthy ? second.channel?.directTransport : undefined);
    this.options.attempts?.setDirectPaths([first.status(this.preferred), second.status(this.preferred)]);
  }

  get current() {
    return !this.first.healthy && this.second.healthy ? this.second : this.first;
  }

  get healthy() { return this.first.healthy || this.second.healthy; }
  get bufferedAmount() {
    if (!this.second.healthy || !this.first.healthy) return this.current.channel?.bufferedAmount;
    return Math.min(this.first.channel!.bufferedAmount, this.second.channel!.bufferedAmount);
  }

  /** Split complete encrypted batches. Keep control probes pinned to the measured connection. */
  next(pendingDelta = 0) {
    if (!this.second.healthy || !this.first.healthy) return this.current;
    const a = this.first, b = this.second;
    const queued = a.channel!.bufferedAmount - b.channel!.bufferedAmount + pendingDelta;
    if (Math.abs(queued) > BATCH_BYTES) this.lastSent = queued > 0 ? b : a;
    else this.lastSent = this.lastSent === a ? b : a;
    return this.lastSent;
  }

  nextNative(queue: Pick<NativePackets, 'pendingBytes'>) {
    // Direct writes stay in Rust until SCTP has capacity, invisible to JS bufferedAmount.
    const a = this.first.channel?.nativeChatTarget, b = this.second.channel?.nativeChatTarget;
    if (a || b) return this.next(queue.pendingBytes(a?.peer) - queue.pendingBytes(b?.peer));
  }

  recover(healthy: boolean, signaling: boolean) {
    const { first, second, preferred } = this;
    if (!second.peer || !preferred) {
      first.peer?.recover(healthy, signaling, first.lastId > 0);
      return;
    }
    for (const lane of [first, second]) {
      if (lane.lastPong !== undefined && !lane.healthy) this.lost(lane);
    }
    if (!second.retrying && !second.healthy && (second.peer.failedAttempt(preferred)
      || (Date.now() - this.started) / SECOND_MS >= getChatPolicy().p2pNegotiationTimeoutSeconds)) this.lost(second);
    first.peer?.recover(first.healthy, signaling, first.retrying);
    second.peer.recover(second.healthy, signaling, second.retrying);
  }

  renew(expiresAt: number) {
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return;
    this.expiresAt = expiresAt;
    this.first.peer?.renew(expiresAt);
    this.second.peer?.renew(expiresAt);
  }

  close() {
    this.closed = true;
    this.options.attempts?.setDirectPaths([]);
    for (const lane of [this.first, this.second]) {
      lane.peer?.close();
      lane.channel?.close();
      lane.reset();
    }
  }
}
