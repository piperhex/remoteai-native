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
import { DirectPool, type DirectLane } from './directPool';
import { FilePeer } from './filePeer';
import { DirectPackets, directPackets } from './directPackets';
import { connectionDiagnostic } from './diagnostics';
import { LinkHealth, LinkProbes, probeExpired, type LinkPath as Path } from './linkHealth';
import type { LinkOptions } from './linkOptions';
import type { ConnectionEndpoints } from './connectionEndpoints';
import { ChannelBackpressureError } from './channelBackpressure';
import { MAX_BUFFER_BYTES, type Channel, type ConnectionMode, type RpcMessage, type Signal } from './protocol';

const TICK_MS = 250;
const PROBE_MS = 1000;
const OUTAGE_TIMEOUT_MS = 60_000;
const TIMER_STALL_MS = 5000;

/** Both paths stay open. Authenticated acknowledgements cover every fragment, including events. */
export class HotLink {
  readonly bulk: BulkTransport;
  private readonly diagnostic;
  private readonly peer: DirectPool;
  private filePeer?: FilePeer;
  private readonly delivery: LinkDelivery;
  private readonly timer: ReturnType<typeof setInterval>;
  private cipher?: LinkCipher;
  private nativePackets?: NativePackets;
  private compressed?: CompressedPackets;
  private compressionEnabled = false;
  private get channel() { return this.peer.current.channel; }
  private get endpointObservation() { return this.peer.current.observation; }
  private readonly directPackets = new DirectPackets({
    send: (payload) => {
      const lane = this.peer.next();
      if (!lane.open) throw new Error('Direct path unavailable');
      try { lane.channel!.send(payload); }
      catch (error) { if (!(error instanceof ChannelBackpressureError)) this.peer.lost(lane); throw error; }
    },
    failed: error => { if (!(error instanceof ChannelBackpressureError) && !this.peer.healthy) this.fallback(); },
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
  private readonly probes = new LinkProbes();
  private relaySince = Date.now();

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
      wide: () => this.mode === 'direct' && this.peer.second.healthy,
      message: options.message, mode: () => this.mode,
    });
    this.delivery.setAvailable(false);
    if (options.publicKey) this.setKey(options.publicKey);
    this.peer = new DirectPool(options, {
      bulk: options.binaryBulk ? (channel, source, secondary) => {
        if (this.filePeer) channel.close(); else this.bulk.attach(channel, source, secondary);
      } : undefined,
      routes: (first, second) => this.bulk.setDirectPaths(first, second),
      diagnostic: this.diagnostic,
      signal: (payload) => this.signal({ type: 'signal', payload }),
      probe: lane => this.probe('direct', undefined, lane),
      receive: (text, lane, endpoints) => this.receive(text, 'direct', endpoints, lane),
      lost: lane => this.lost(lane),
    });
    this.peer.start();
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
      this.nativePackets = new NativePackets(this.cipher, () => this.receiveFailure(), () => this.flushDelivery());
      return;
    }
    if (this.cipher.supportsBinaryPlaintext) {
      const codec = this.options.createPacketCompression?.();
      if (codec) this.compressed = new CompressedPackets(codec, this.cipher,
        () => this.receiveFailure(), () => this.flushDelivery());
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

  private probeCapabilities(lane?: DirectLane) {
    const enabled = this.options.binaryBulk === true;
    return { packetBatching: true, parallelResponses: true, ...this.peer.capabilities(lane),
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

  private lost(lane: DirectLane) {
    this.probes.clear(lane);
    if (!this.peer.healthy) { this.fallback(); return; }
    this.choose();
    // Channel writes can fail inside a delivery flush. Retry on the survivor after that flush unwinds.
    if (this.selected === 'direct') queueMicrotask(() => {
      if (this.selected === 'direct') this.flushDelivery(true);
    });
  }

  private transmit(path: Path, frame: object, standby = false, pinned?: DirectLane): boolean {
    if (!this.cipher || this.closed) return false;
    const data = 'kind' in frame && frame.kind === 'data';
    const buffered = path === 'relay' ? this.options.relayBuffered()
      : (pinned?.channel?.bufferedAmount ?? this.peer.bufferedAmount ?? MAX_BUFFER_BYTES)
        + this.directPackets.bufferedAmount;
    const pending = data ? (this.nativePackets?.bufferedAmount ?? this.compressed?.bufferedAmount ?? 0) : 0;
    if (buffered === undefined || buffered + pending >= MAX_BUFFER_BYTES) return false;
    if (path === 'direct' && !(pinned ?? this.peer.current).open) return false;
    if (path === 'relay' && (!this.relay || this.quotaBlocked)) return false;
    const text = JSON.stringify(frame);
    if (this.nativePackets) {
      const delivery = frame as DeliveryData & { lane?: string };
      // When neither lane can send inside Rust, choose once per encrypted batch at write time.
      const direct = data && path === 'direct' && !!this.nativeCipher?.sendDirect;
      const scheduled = direct ? this.peer.nextNative(this.nativePackets) : undefined;
      const lane = pinned ?? scheduled ?? this.peer.current;
      const target = lane.channel?.nativeChatTarget;
      return this.nativePackets.send({ text, compress: this.compressionEnabled && data,
        available: MAX_BUFFER_BYTES - buffered, standby: standby && !!target,
        target: path === 'direct' ? target : undefined,
        sendFailed: () => {
          const current = lane.channel?.nativeChatTarget;
          if (target && current?.peer === target.peer && current.channel === target.channel) this.peer.lost(lane);
        },
        key: data ? `${path}:${scheduled?.id ?? 0}:${delivery.lane ?? 'ordered'}:${delivery.sequence}` : undefined,
        write: payload => { this.writePacket(path, payload, data, pinned ?? scheduled); } });
    }
    if (this.compressionEnabled && this.compressed && data) {
      const delivery = frame as DeliveryData & { lane?: string };
      return this.compressed.send(`${path}:${delivery.lane ?? 'ordered'}:${delivery.sequence}`, text,
        payload => { if (!this.closed) this.writePacket(path, payload, true); });
    }
    return !isNativeSession(this.cipher) && this.writePacket(path, this.cipher.encrypt(text), data, pinned);
  }

  private writePacket(path: Path, payload: string, data: boolean, pinned?: DirectLane): boolean {
    try {
      if (path === 'relay') return !this.quotaBlocked && this.signal({ type: 'relay', payload });
      const channel = pinned?.channel ?? this.channel;
      if (channel?.readyState !== 'open') return false;
      if (data && !pinned) this.directPackets.send(payload, true);
      else channel.send(payload);
      return true;
    } catch (error) {
      if (path === 'relay') this.health.reset(path);
      else if (pinned && !(error instanceof ChannelBackpressureError)) this.peer.lost(pinned);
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

  private probe(path: Path, fallbackFor?: number, lane?: DirectLane) {
    if (path === 'direct' && !lane) {
      if (this.peer.first.open) this.probe(path, undefined, this.peer.first);
      if (this.peer.second.open) this.probe(path, undefined, this.peer.second);
      return;
    }
    const id = this.probes.start(path, lane);
    const frame = { kind: 'ping', id, fallbackFor, ...this.probeCapabilities(lane) };
    if (!this.transmit(path, frame, false, lane)) this.probes.cancel(id);
  }

  receive(payload: string, path: Path = 'relay', endpoints?: ConnectionEndpoints, lane?: DirectLane) {
    if (this.closed || !this.cipher) return;
    try {
      const packets = path === 'direct' ? directPackets(payload) : [payload];
      for (const packet of packets) this.receivePacket(packet, path, endpoints, lane);
    } catch { this.receiveFailure(); }
  }

  private receiveFailure() { this.fail('连接校验失败，请重新连接电脑。'); }

  private flushDelivery(force = false) {
    if (this.closed) return;
    try { this.delivery.flush(force); } catch { this.receiveFailure(); }
  }

  private receivePacket(payload: string, path: Path, endpoints?: ConnectionEndpoints, lane?: DirectLane) {
    if (this.closed || !this.cipher) return;
    if (this.nativePackets) {
      this.nativePackets.receive(payload, text => this.acceptFrame(text, path, endpoints, lane)); return;
    }
    if (isCompressedPacket(payload)) {
      if (!this.compressed) throw new Error('Compression unavailable');
      this.compressed.receive(payload, text => this.acceptFrame(text, path, endpoints, lane));
      return;
    }
    if (isNativeSession(this.cipher)) return;
    const text = this.cipher.decrypt(payload);
    if (text === null) return;
    this.acceptFrame(text, path, endpoints, lane);
  }

  private acceptFrame(text: string, path: Path, endpoints?: ConnectionEndpoints, lane?: DirectLane) {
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
    if (frame.kind === 'pong') this.pong(frame, path, lane);
    else this.ping(frame, path, endpoints, lane);
  }

  private ping(frame: Record<string, unknown>, path: Path, endpoints?: ConnectionEndpoints, lane?: DirectLane) {
    if (!Number.isSafeInteger(frame.id)) throw new Error('Invalid probe');
    this.peer.negotiate(frame, lane);
    if (path === 'direct') this.probes.received = Math.max(this.probes.received, Number(frame.id));
    else if (this.selected === 'direct' && this.healthy('relay')) {
      if (this.probes.allowsFallback(frame.fallbackFor)) this.fallback(false);
    }
    this.transmit(path, { kind: 'pong', id: frame.id, ...this.probeCapabilities(lane),
      observedEndpoint: path === 'direct' ? endpoints?.remote : undefined }, false, lane);
  }

  private pong(frame: Record<string, unknown>, path: Path, lane?: DirectLane) {
    const firstReply = !this.healthy(path);
    const probe = this.probes.acknowledge(path, frame, lane);
    if (!probe) return;
    if (lane) this.peer.publish();
    this.peer.negotiate(frame, lane);
    const roundTrip = this.health.record(path, probe.at, firstReply);
    if (firstReply) this.options.attempts?.available(path, roundTrip,
      lane?.observation.read(lane.channel, probe.route), probe.route?.transport);
    if (path === 'relay') this.relayTimedOut = false;
    this.choose();
  }

  private healthy(path: Path) {
    const open = path === 'relay' ? this.relay && !this.quotaBlocked : this.peer.healthy;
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
        this.probes.expire(now);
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
    this.probes.clear(path);
  }

  fallback(notify = true) {
    const lost = notify && this.selected === 'direct' && this.healthy('relay') && this.probes.received;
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
    this.compressed?.close();
    this.nativePackets?.close();
    this.cipher?.destroy();
    this.delivery.clear();
    this.probes.clear();
    this.options.mode('offline');
  }
}
