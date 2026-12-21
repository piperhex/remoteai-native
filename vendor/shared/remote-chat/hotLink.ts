import { SessionCipher } from './cipher';
import { isNativeSession, type LinkCipher } from './nativeSessionCipher';
import { NativePackets } from './nativePackets';
import { CompressedPackets, isCompressedPacket } from './compressedPackets';
import { PACKET_COMPRESSION } from './packetCompression';
import { BulkTransport } from './bulkTransport';
import { deliveryFrame, type DeliveryData } from './delivery';
import { fitsRelayChunkLimit } from './framing';
import { LinkDelivery } from './linkDelivery';
import type { TransferProgress } from './uploadProgress';
import { HotPeer } from './hotPeer';
import { FilePeer } from './filePeer';
import { DirectPackets, directPackets } from './directPackets';
import { connectionDiagnostic } from './diagnostics';
import { LinkHealth, probeExpired, type LinkPath as Path } from './linkHealth';
import type { LinkOptions } from './linkOptions';
import type { ConnectionEndpoints } from './connectionEndpoints';
import { PeerEndpointObservation, type RouteSnapshot } from './peerEndpointObservation';
import { ChannelBackpressureError } from './channelBackpressure';
import { MAX_BUFFER_BYTES, type Channel, type ConnectionMode, type RpcMessage, type Signal } from './protocol';

const TICK_MS = 250;
const PROBE_MS = 1000;
const MAX_PENDING_PROBES = 128;
const OUTAGE_TIMEOUT_MS = 60_000;
const TIMER_STALL_MS = 5000;

/** Both paths stay open. Authenticated acknowledgements cover every fragment, including events. */
export class HotLink {
  readonly bulk: BulkTransport;
  private readonly diagnostic;
  private readonly peer: HotPeer;
  private filePeer?: FilePeer;
  private readonly delivery: LinkDelivery;
  private readonly timer: ReturnType<typeof setInterval>;
  private cipher?: LinkCipher;
  private nativePackets?: NativePackets;
  private compressed?: CompressedPackets;
  private compressionEnabled = false;
  private channel?: Channel;
  private readonly endpointObservation = new PeerEndpointObservation();
  private readonly directPackets = new DirectPackets({
    send: (payload) => {
      if (this.channel?.readyState !== 'open') throw new Error('Direct path unavailable');
      this.channel.send(payload);
    },
    failed: error => { if (!(error instanceof ChannelBackpressureError)) this.fallback(); },
  });
  private relay = true;
  private relayTimedOut = false;
  private quotaBlocked = false;
  private closed = false;
  private mode: ConnectionMode = 'connecting';
  private selected?: Path;
  private selectedTransport?: Channel['directTransport'];
  private readonly health: LinkHealth;
  private outageSince = Date.now();
  private lastTick = Date.now();
  private expiresAt = 0;
  private established = false;
  private lastProbe = 0;
  private probeId = 0;
  private peerDirectProbe = 0;
  private confirmedDirectProbe = 0;
  private relaySince = Date.now();
  private readonly probes = new Map<number, { path: Path; at: number; route?: RouteSnapshot }>();

  constructor(private readonly options: LinkOptions) {
    this.health = new LinkHealth(options.raceDirectOnStart);
    this.bulk = new BulkTransport(options.bulkRelay);
    this.diagnostic = connectionDiagnostic(options.sessionId, options.desktop, (event, fields) => {
      if (!this.closed && this.relay && options.diagnosticsEnabled?.() && options.relayBuffered() < MAX_BUFFER_BYTES) {
        options.signal({ type: 'diagnostic', sessionId: options.sessionId, payload: { event, ...fields } });
      }
    });
    this.delivery = new LinkDelivery({
      send: (frame, retry) => this.sendData(frame, retry),
      message: options.message, mode: () => this.mode,
    });
    this.delivery.setAvailable(false);
    if (options.publicKey) this.setKey(options.publicKey);
    this.peer = new HotPeer({ ...options,
      bulkChannel: options.binaryBulk ? (channel, source) => {
        if (this.filePeer) channel.close(); else this.bulk.attach(channel, source);
      } : undefined,
      diagnostic: this.diagnostic,
      signal: (payload) => this.signal({ type: 'signal', payload }),
      channel: (channel) => this.attach(channel), disconnected: () => this.fallback(),
    });
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  get resumable() { return !this.closed && Boolean(this.cipher); }
  reportDiagnostic: import('./diagnostics').ConnectionDiagnostic = (event, fields) => this.diagnostic(event, fields);
  get connectionMode() { return this.mode; }
  get nativeSyncHandle() { return this.peer.nativeSyncHandle; }
  get nativeCipher() { return this.cipher && isNativeSession(this.cipher) ? this.cipher : undefined; }
  createBulkCipher(context: Parameters<SessionCipher['createBulkCipher']>[0]) {
    if (!this.cipher) throw new Error('Session unavailable');
    return this.cipher.createBulkCipher(context);
  }
  get directTransport() { return this.selectedTransport; }
  get directEndpoints() {
    if (this.closed || this.mode !== 'direct' || this.selectedTransport !== this.channel?.directTransport) return;
    return this.endpointObservation.read(this.channel);
  }
  openNativeMedia(viewId: string) { return this.peer.openNativeMedia(viewId); }
  offer() { return this.peer.offer(); }
  renew(expiresAt: number) { this.expiresAt = expiresAt; this.peer.renew(expiresAt); }

  private setKey(key: string) {
    if (this.cipher) throw new Error('Session key cannot change');
    const options = { ...this.options, publicKey: key };
    this.cipher = this.options.createSessionCipher?.(options) ?? new SessionCipher(options);
    if (isNativeSession(this.cipher)) {
      this.nativePackets = new NativePackets(this.cipher, () => this.receiveFailure(), () => this.flushCompressed());
      return;
    }
    if (this.cipher.supportsBinaryPlaintext) {
      const codec = this.options.createPacketCompression?.();
      if (codec) this.compressed = new CompressedPackets(codec, this.cipher,
        () => this.receiveFailure(), () => this.flushCompressed());
    }
  }

  async acceptSignal(signal: Signal) {
    if (this.closed) return;
    if (signal.kind === 'key') {
      this.setKey(signal.key);
      this.startProbes();
      return;
    }
    if ('lane' in signal && signal.lane === 'file') {
      this.enableFilePeer(); this.filePeer?.accept(signal); return;
    }
    this.peer.accept(signal);
  }

  private startProbes() {
    this.lastProbe = this.relaySince = Date.now();
    this.probe('relay');
    // A direct channel may already have opened before the verified key arrived.
    this.probe('direct');
  }

  private enableFilePeer() {
    if (this.bulk.shared || this.filePeer || !this.options.binaryBulk) return;
    this.bulk.isolate();
    this.filePeer = new FilePeer(this.options, this.bulk);
  }

  private probeCapabilities() {
    const enabled = this.options.binaryBulk === true;
    return { packetBatching: true, parallelResponses: true,
      packetCompression: this.compressed || this.nativePackets ? PACKET_COMPRESSION : undefined,
      fileConnectionV1: enabled,
      sharedBulkV1: enabled && this.options.sharedBulk !== false && !this.filePeer ? true : undefined };
  }

  private negotiateBulk(frame: Record<string, unknown>) {
    if (this.bulk.shared || this.filePeer || !this.options.binaryBulk || frame.fileConnectionV1 !== true) return;
    // Older peers replace the primary bulk channel with a second RTC peer. Both ends must agree to retain it.
    if (this.options.sharedBulk === false || frame.sharedBulkV1 !== true) { this.enableFilePeer(); return; }
    this.bulk.share();
  }

  private signal(message: object): boolean {
    if (this.closed || !this.relay) return false;
    try { this.options.signal({ ...message, sessionId: this.options.sessionId }); return true; }
    catch {
      // A rejected write need not produce a socket close. A host keeps probing its shared socket.
      if (!this.reconnectViewer()) {
        this.resetProbes('relay');
        this.choose();
      }
      return false;
    }
  }

  private reconnectViewer() {
    if (this.options.desktop || !this.options.reconnectRelay || !this.resumable || !this.relay) return false;
    this.setRelayAvailable(false);
    this.options.reconnectRelay();
    return true;
  }

  private attach(channel: Channel) {
    if (this.closed) { channel.close(); return; }
    const previous = this.channel;
    this.endpointObservation.clear();
    this.directPackets.clear();
    this.channel = channel;
    previous?.close();
    this.resetProbes('direct');
    channel.onOpen(() => { if (this.channel === channel) this.probe('direct'); });
    channel.onClose(() => { if (this.channel === channel) this.fallback(); });
    channel.onMessage((payload, endpoints) => {
      if (this.channel === channel) this.receive(payload, 'direct', endpoints ?? channel.connectionEndpoints);
    });
    if (channel.readyState === 'open') this.probe('direct');
  }

  private transmit(path: Path, frame: object, standby = false): boolean {
    if (!this.cipher || this.closed) return false;
    const data = 'kind' in frame && frame.kind === 'data';
    const buffered = path === 'relay' ? this.options.relayBuffered()
      : (this.channel?.bufferedAmount ?? MAX_BUFFER_BYTES) + this.directPackets.bufferedAmount;
    const pending = data ? (this.nativePackets?.bufferedAmount ?? this.compressed?.bufferedAmount ?? 0) : 0;
    if (buffered === undefined || buffered + pending >= MAX_BUFFER_BYTES) return false;
    if (path === 'direct' && this.channel?.readyState !== 'open') return false;
    if (path === 'relay' && (!this.relay || this.quotaBlocked)) return false;
    const text = JSON.stringify(frame);
    if (this.nativePackets) {
      const delivery = frame as DeliveryData & { lane?: string };
      const target = this.channel?.nativeChatTarget;
      return this.nativePackets.send({ text, compress: this.compressionEnabled && data,
        available: MAX_BUFFER_BYTES - buffered, standby: standby && !!target,
        target: path === 'direct' ? target : undefined,
        sendFailed: () => {
          const current = this.channel?.nativeChatTarget;
          if (target && current?.peer === target.peer && current.channel === target.channel) this.fallback();
        },
        key: data ? `${path}:${delivery.lane ?? 'ordered'}:${delivery.sequence}` : undefined,
        write: payload => { this.writePacket(path, payload, data); } });
    }
    if (this.compressionEnabled && this.compressed && data) {
      const delivery = frame as DeliveryData & { lane?: string };
      return this.compressed.send(`${path}:${delivery.lane ?? 'ordered'}:${delivery.sequence}`, text,
        payload => { if (!this.closed) this.writePacket(path, payload, true); });
    }
    return !isNativeSession(this.cipher) && this.writePacket(path, this.cipher.encrypt(text), data);
  }

  private writePacket(path: Path, payload: string, data: boolean): boolean {
    try {
      if (path === 'relay') return !this.quotaBlocked && this.signal({ type: 'relay', payload });
      if (this.channel?.readyState !== 'open') return false;
      this.directPackets.send(payload, data);
      return true;
    } catch (error) {
      if (!(path === 'direct' && error instanceof ChannelBackpressureError)) this.health.reset(path);
      return false;
    }
  }

  private sendData(frame: DeliveryData, retry: boolean): boolean {
    if (!this.selected) return false;
    const alternative = this.selected === 'direct' ? 'relay' : 'direct';
    const sent = this.transmit(this.selected, frame);
    // A successful heartbeat does not prove data or acknowledgements are getting through.
    // Keep retrying the selected path and let the other healthy path recover the same sequence.
    if ((retry || !sent) && this.healthy(alternative)
      && (alternative !== 'relay' || fitsRelayChunkLimit(frame.text))) {
      return this.transmit(alternative, frame, alternative === 'relay' && !retry) || sent;
    }
    return sent;
  }

  private probe(path: Path, fallbackFor?: number) {
    const id = ++this.probeId;
    this.probes.set(id, { path, at: Date.now(),
      route: path === 'direct' ? this.endpointObservation.capture(this.channel) : undefined });
    // A very large configured timeout must not retain unanswered probes indefinitely.
    if (this.probes.size > MAX_PENDING_PROBES) this.probes.delete(this.probes.keys().next().value!);
    const frame = { kind: 'ping', id, fallbackFor, ...this.probeCapabilities() };
    if (!this.transmit(path, frame)) this.probes.delete(id);
  }

  receive(payload: string, path: Path = 'relay', endpoints?: ConnectionEndpoints) {
    if (this.closed || !this.cipher) return;
    try {
      const packets = path === 'direct' ? directPackets(payload) : [payload];
      for (const packet of packets) this.receivePacket(packet, path, endpoints);
    } catch { this.receiveFailure(); }
  }

  private receiveFailure() { this.fail('连接校验失败，请重新连接电脑。'); }

  private flushCompressed() {
    if (this.closed) return;
    try { this.delivery.flush(); } catch { this.receiveFailure(); }
  }

  private receivePacket(payload: string, path: Path, endpoints?: ConnectionEndpoints) {
    if (this.closed || !this.cipher) return;
    if (this.nativePackets) {
      this.nativePackets.receive(payload, text => this.acceptFrame(text, path, endpoints)); return;
    }
    if (isCompressedPacket(payload)) {
      if (!this.compressed) throw new Error('Compression unavailable');
      this.compressed.receive(payload, text => this.acceptFrame(text, path, endpoints));
      return;
    }
    if (isNativeSession(this.cipher)) return;
    const text = this.cipher.decrypt(payload);
    if (text === null) return;
    this.acceptFrame(text, path, endpoints);
  }

  private acceptFrame(text: string, path: Path, endpoints?: ConnectionEndpoints) {
    if (this.closed) return;
    const frame = deliveryFrame(text);
    if (frame.kind === 'close') { this.close(false); return; }
    if (frame.kind !== 'ping' && frame.kind !== 'pong') {
      this.delivery.accept(frame, (ack) => { this.transmit(path, ack); }, path);
      return;
    }
    if (frame.packetCompression === PACKET_COMPRESSION) {
      this.compressionEnabled = Boolean(this.compressed || this.nativePackets);
    }
    this.negotiateBulk(frame);
    if (frame.parallelResponses === true) this.delivery.enableResponses();
    if (path === 'direct' && frame.packetBatching === true) this.directPackets.enable();
    if (frame.kind === 'pong') this.pong(frame, path);
    else this.ping(frame, path, endpoints);
  }

  private ping(frame: Record<string, unknown>, path: Path, endpoints?: ConnectionEndpoints) {
    if (!Number.isSafeInteger(frame.id)) throw new Error('Invalid probe');
    if (path === 'direct') this.peerDirectProbe = Math.max(this.peerDirectProbe, Number(frame.id));
    else if (this.selected === 'direct' && this.healthy('relay')) {
      // A newer authenticated direct round trip supersedes a delayed standby notification.
      const lost = frame.fallbackFor;
      if (typeof lost === 'number' && Number.isSafeInteger(lost)
        && lost >= this.confirmedDirectProbe && lost <= this.probeId) this.fallback(false);
    }
    this.transmit(path, { kind: 'pong', id: frame.id, ...this.probeCapabilities(),
      observedEndpoint: path === 'direct' ? endpoints?.remote : undefined });
  }

  private pong(frame: Record<string, unknown>, path: Path) {
    const id = Number(frame.id);
    const probe = this.probes.get(id);
    if (!probe || probe.path !== path || probeExpired(path, probe.at)) return;
    this.probes.delete(id);
    const firstReply = !this.healthy(path);
    if (path === 'direct') {
      this.confirmedDirectProbe = Math.max(this.confirmedDirectProbe, id);
      this.endpointObservation.confirm({ channel: this.channel, route: probe.route,
        id, endpoint: frame.observedEndpoint });
    }
    const roundTrip = this.health.record(path, probe.at, firstReply);
    if (firstReply) this.options.attempts?.available(path, roundTrip,
      path === 'direct' ? this.endpointObservation.read(this.channel, probe.route) : undefined, probe.route?.transport);
    if (path === 'relay') this.relayTimedOut = false;
    this.choose();
  }

  private healthy(path: Path) {
    const open = path === 'relay' ? this.relay && !this.quotaBlocked : this.channel?.readyState === 'open';
    return open && this.health.fresh(path);
  }

  private choose() {
    if (this.closed) return;
    this.resumeDelivery();
    const direct = this.healthy('direct');
    const relay = this.healthy('relay');
    const now = Date.now();
    const stable = this.health.directReady(now);
    // Give the first relay round trip a head start, never wait for a dead or quota-blocked relay.
    const starting = this.options.startOnRelay && !this.established && this.relay && !this.quotaBlocked
      && now - this.relaySince < TICK_MS;
    let path: Path | undefined;
    if (starting) path = relay ? 'relay' : undefined;
    else if (direct && (stable || this.selected === 'direct' || !relay)) path = 'direct';
    else if (relay) path = 'relay';
    const changed = path !== this.selected;
    if (changed) this.directPackets.clear();
    if (changed && path !== 'direct') this.endpointObservation.clear();
    this.selected = path;
    // A multiplexer can switch as a heartbeat expires. Log only the route selected for authenticated traffic.
    const transport = path === 'direct' ? this.channel?.directTransport : undefined;
    const switched = !changed && transport && transport !== this.selectedTransport;
    this.selectedTransport = transport;
    if (switched) this.options.attempts?.directEndpoints(this.directEndpoints, transport);
    this.delivery.setAvailable(Boolean(path) || !this.expiresAt);
    if (path) { this.outageSince = Date.now(); this.established = true; }
    const mode = path ?? 'connecting';
    if (mode !== this.mode) {
      this.diagnostic('mode', { mode, directHealthy: direct, relayHealthy: relay });
      this.mode = mode;
      this.bulk.setMode(mode);
      this.options.mode(mode);
    }
    if (changed && path) this.delivery.flush(true);
  }

  private tick() {
    if (this.closed) return;
    try {
      const now = Date.now();
      if (this.expiresAt && now >= this.expiresAt) { this.close(); return; }
      if (now - this.lastProbe >= PROBE_MS) {
        this.lastProbe = now;
        for (const [id, probe] of this.probes) {
          if (probeExpired(probe.path, probe.at, now)) this.probes.delete(id);
        }
        this.probe('direct');
        this.probe('relay');
      }
      this.choose();
      this.delivery.flush();
      this.peer.recover(this.healthy('direct'), this.relay);
      this.filePeer?.tick(this.relay);
      // Relay probes traverse the coordinator and the remote UI; brief stalls must not reset that socket.
      const lastRelay = Math.max(this.relaySince, this.health.lastRelay);
      if (this.relay && !this.quotaBlocked && !this.relayTimedOut && probeExpired('relay', lastRelay, now)) {
        this.relayTimedOut = true;
        this.options.attempts?.relay('timeout');
        this.diagnostic('relay-timeout', { elapsedMs: now - lastRelay });
        // A silent viewer does not prove the host's shared coordinator socket is broken.
        // Keep probing it; native WebSocket heartbeats recover an actual host socket outage.
        this.reconnectViewer();
      }
      // Keep established sessions through mobile background outages, bounded by the authenticated lease.
      if (!this.selected && !(this.established && this.expiresAt > now)
        && now - this.outageSince > OUTAGE_TIMEOUT_MS) this.fail('连接已中断，请重新连接电脑。');
    } catch { this.fail('连接暂时中断，请重新连接电脑。'); }
  }

  private resumeDelivery() {
    const now = Date.now();
    // Socket callbacks can resume before timers after a suspended JS runtime.
    if (this.expiresAt && now - this.lastTick > TIMER_STALL_MS) {
      this.delivery.setAvailable(false, this.lastTick);
    }
    this.lastTick = now;
  }

  private resetProbes(path: Path) {
    // A late authenticated reply only proves the socket/channel that carried its probe.
    this.health.reset(path);
    for (const [id, probe] of this.probes) if (probe.path === path) this.probes.delete(id);
  }

  fallback(notify = true) {
    const lost = notify && this.selected === 'direct' && this.healthy('relay') && this.peerDirectProbe;
    this.endpointObservation.clear();
    this.resetProbes('direct');
    this.choose();
    if (lost) this.probe('relay', lost);
  }
  enableRelay() {
    if (this.closed) return;
    if (this.relay && !this.established) this.startProbes();
    else this.setRelayAvailable(true);
  }

  setRelayQuotaBlocked(blocked: boolean) {
    if (this.closed || this.quotaBlocked === blocked) return;
    this.quotaBlocked = blocked;
    this.bulk.setRelayBlocked(blocked);
    this.resetProbes('relay');
    this.relaySince = Date.now();
    if (!blocked) this.probe('relay');
    this.choose();
  }

  setRelayAvailable(available: boolean) {
    if (this.closed) return;
    this.relay = available;
    if (!available) this.options.bulkRelay?.suspend?.();
    this.relayTimedOut = false;
    this.resetProbes('relay');
    this.relaySince = Date.now();
    if (available) this.probe('relay');
    this.choose();
  }

  async send(message: RpcMessage, progress?: TransferProgress): Promise<void> {
    this.choose();
    return this.delivery.send(message, progress);
  }

  private fail(message: string) {
    this.diagnostic('link-failed');
    this.options.error(message);
    this.close();
  }

  close(notify = true) {
    if (this.closed) return;
    if (notify) { this.transmit('direct', { kind: 'close' }); this.transmit('relay', { kind: 'close' }); }
    this.closed = true;
    this.bulk.close();
    this.endpointObservation.clear();
    this.directPackets.clear();
    clearInterval(this.timer);
    this.peer.close();
    this.filePeer?.close();
    this.channel?.close();
    this.compressed?.close();
    this.nativePackets?.close();
    this.cipher?.destroy();
    this.delivery.clear();
    this.probes.clear();
    this.options.mode('offline');
  }
}
