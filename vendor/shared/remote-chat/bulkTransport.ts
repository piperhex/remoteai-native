import { BULK_LIMITS, BulkError, bulkAssert } from './bulkLimits';
import { decodeBulkRecord } from './bulkProtocol';
import type { ConnectionMode, DirectTransport } from './protocol';
import { OrderedFileRecords } from './orderedFileRecords';

type Source = 'rtc' | 'native';
type Slot = Source | 'rtc2' | 'native2';
const slotFor = (transport: DirectTransport, second: boolean): Slot => {
  if (second) return transport === 'rtc' ? 'rtc2' : 'native2';
  return transport === 'rtc' ? 'rtc' : 'native';
};

const PATH_READY_TIMEOUT_MS = 15_000;
const PATH_READY_POLL_MS = 25;

function yieldToChat() {
  // Background WebViews can throttle timers. Prefer the host's cooperative task scheduler when present.
  const { scheduler } = globalThis as { scheduler?: { yield?(): Promise<void> } };
  return scheduler?.yield?.() ?? new Promise<void>(resolve => setTimeout(resolve, 0));
}

function recordLimit(channel?: BinaryChannel) {
  const limit = channel?.maxRecordBytes;
  return limit && Number.isFinite(limit) ? Math.min(limit, BULK_LIMITS.recordBytes) : BULK_LIMITS.recordBytes;
}

export type BulkPath = 'direct' | 'relay';
export interface BinaryChannel {
  readonly nativeRtcHandle?: { peer: string; channel: string };
  readonly maxRecordBytes?: number;
  readonly readyState: string; readonly bufferedAmount: number;
  send(bytes: Uint8Array): void; close(): void;
  sendBatch?(records: readonly Uint8Array[]): Promise<void>;
  onOpen?(callback: () => void): void;
  onMessage(callback: (bytes: Uint8Array) => void): void;
  onLow(callback: () => void): () => void;
  onClose(callback: () => void): void;
}
interface Receiver {
  recordBytes?: number;
  epoch: string; path: BulkPath; record: (bytes: Uint8Array) => void; failed: (error: BulkError) => void;
}
interface StreamReceiver {
  epoch: string; record: (bytes: Uint8Array) => void; changed: () => void; closed: () => void;
}
export interface BulkRelay {
  readonly independent?: boolean;
  suspend?: () => void;
  close?: () => void;
  available: () => boolean;
  send: (bytes: Uint8Array) => Promise<void>;
  sendBatch?: (records: readonly Uint8Array[], signal?: AbortSignal) => Promise<void>;
}

/** Bulk bypasses chat delivery. Files renegotiate on path changes; port streams retain their byte offsets. */
export class BulkTransport {
  private channel?: BinaryChannel;
  private readonly channels = new Map<Slot, BinaryChannel>();
  private first?: Slot;
  private second?: Slot;
  private parallel = false;
  private fileRoutes: BinaryChannel[] = [];
  private readonly reserved = new WeakMap<BinaryChannel, number>();
  private readonly channelQueues = new WeakMap<BinaryChannel, Promise<void>>();
  private lastFile?: BinaryChannel;
  private mode: ConnectionMode = 'connecting';
  private readonly receivers = new Map<string, Receiver & { ordered: OrderedFileRecords }>();
  private readonly streams = new Map<string, StreamReceiver>();
  private readonly invalidated = new Set<() => void>();
  private outgoing = Promise.resolve();
  private rtcBurstBytes = 0;
  private generation = 0;
  private negotiation: 'initial' | 'shared' | 'independent' = 'initial';
  private relayBlocked = false;
  private closed = false;
  constructor(private readonly relay?: BulkRelay) {}

  get recordBytes() { return recordLimit(this.path === 'direct' ? this.channel : undefined); }
  get streamCount() { return this.streams.size; }
  get parallelFiles() { return this.path === 'direct' && this.fileRoutes.length === 2; }

  // Mesh may win the race to open. A new file can still use Rust's direct cipher-to-RTC sender
  // without moving port streams or an active transfer off their existing binary channel.
  private get fileChannel() {
    if (this.path !== 'direct') return;
    if (this.parallel) return this.active(this.first) ?? this.active(this.second) ?? this.channel;
    const rtc = this.channels.get('rtc');
    if (this.shared && rtc?.readyState === 'open' && rtc.nativeRtcHandle) return rtc;
    return this.channel;
  }
  get nativeRtcHandle() { return this.fileChannel?.nativeRtcHandle; }
  fileSender() {
    const channel = this.fileChannel;
    return { target: channel?.nativeRtcHandle, recordBytes: recordLimit(channel) };
  }
  private active(slot?: Slot) {
    const channel = slot && this.channels.get(slot);
    if (channel?.readyState === 'open') return channel;
  }

  /** Joining never restarts a transfer. A failed lane can have unreceived records,
   * so resume from an authenticated block boundary with a fresh transfer epoch.
   */
  setDirectPaths(first?: DirectTransport, second?: DirectTransport) {
    if (this.closed || !this.shared) return;
    if (!this.parallel && !first && !second) return;
    const a = first && slotFor(first, false), b = second && slotFor(second, true);
    if (this.parallel && this.first === a && this.second === b) return;
    this.parallel = true;
    this.first = a;
    this.second = b;
    this.selectChannel();
  }

  /** Choose once per batch, including direct Rust encryption-to-SCTP submission. */
  nextFileChannel(recordBytes: number) {
    if (!this.parallel || this.path !== 'direct') return;
    const a = this.active(this.first), b = this.active(this.second);
    if (!a || recordLimit(a) < recordBytes) {
      bulkAssert(b && recordLimit(b) >= recordBytes, 'PATH_UNAVAILABLE');
      return b;
    }
    if (!b || recordLimit(b) < recordBytes) return a;
    const outstanding = (this.reserved.get(a) ?? 0) - (this.reserved.get(b) ?? 0);
    const delta = a.bufferedAmount - b.bufferedAmount + outstanding;
    if (Math.abs(delta) > BULK_LIMITS.transportLowBytes || outstanding && delta) {
      this.lastFile = delta > 0 ? b : a;
    } else this.lastFile = this.lastFile === a ? b : a;
    return this.lastFile;
  }

  /** Native sends bypass the JS channel's bufferedAmount. Include outstanding IPC work when choosing a lane. */
  async withFileChannel<T>(recordBytes: number, send: (lane?: BinaryChannel) => Promise<T>) {
    const channel = this.nextFileChannel(recordBytes);
    if (!channel) return send();
    const bytes = recordBytes * BULK_LIMITS.sendBatchRecords;
    this.reserved.set(channel, (this.reserved.get(channel) ?? 0) + bytes);
    try { return await send(channel); }
    finally { this.reserved.set(channel, this.reserved.get(channel)! - bytes); }
  }

  currentFileTarget(channel?: BinaryChannel) {
    if (!channel) return this.nativeRtcHandle;
    if (this.path === 'direct' && this.writable(channel)) return channel.nativeRtcHandle;
  }

  get shared() { return this.negotiation === 'shared'; }
  private get independent() { return this.negotiation === 'independent'; }

  get path(): BulkPath | undefined {
    if (this.closed) return undefined;
    if ((this.independent || this.mode === 'direct') && this.channel?.readyState === 'open') return 'direct';
    // A direct chat path may have no binary lane on an older native bridge.
    const canRelay = this.independent || this.mode === 'relay' || this.shared && this.mode === 'direct';
    if (canRelay && !this.relayBlocked && this.relay?.available()) return 'relay';
    return undefined;
  }
  share() {
    if (this.negotiation !== 'initial') return;
    this.negotiation = 'shared';
    this.notifyStreams();
  }
  isolate() {
    if (this.negotiation !== 'initial') return;
    this.negotiation = 'independent';
    for (const channel of this.channels.values()) channel.close();
    this.channels.clear(); this.channel = undefined;
    this.invalidate(); this.notifyStreams();
  }
  relayChanged() {
    if (this.path !== 'direct') this.invalidate();
    this.notifyStreams();
  }
  setRelayBlocked(blocked: boolean) {
    if (this.relayBlocked === blocked) return;
    this.relayBlocked = blocked; this.relayChanged();
  }
  async prepare(signal?: AbortSignal) {
    if (this.negotiation === 'initial' && !this.relay?.independent) return;
    const started = Date.now();
    while (!this.path) {
      bulkAssert(!signal?.aborted, 'CANCELLED');
      const waiting = !this.closed && this.mode !== 'offline' && Date.now() - started < PATH_READY_TIMEOUT_MS;
      bulkAssert(waiting, 'PATH_UNAVAILABLE');
      await new Promise(resolve => setTimeout(resolve, PATH_READY_POLL_MS));
    }
  }
  attach(channel: BinaryChannel, kind: Source = 'rtc', secondary = false) {
    const source: Slot = secondary ? (kind === 'rtc' ? 'rtc2' : 'native2') : kind;
    if (this.closed) { channel.close(); return; }
    if (this.channels.get(source) === channel) return;
    const previous = this.channels.get(source);
    this.channels.set(source, channel);
    this.selectChannel();
    previous?.close();
    channel.onOpen?.(() => this.selectChannel());
    // Each peer can select a different live direct transport; authenticated epochs fence old records.
    channel.onMessage(bytes => {
      if (this.channels.get(source) !== channel) return;
      try { this.receive(bytes, 'direct'); } catch { channel.close(); }
    });
    channel.onClose(() => {
      if (this.channels.get(source) !== channel) return;
      this.channels.delete(source); this.selectChannel();
    });
  }
  private selectChannel() {
    if (this.closed) return;
    const channels = this.parallel
      ? [this.active(this.first), this.active(this.second)].filter((item): item is BinaryChannel => !!item)
      : [...this.channels].filter(([slot]) => slot === 'rtc' || slot === 'native').map(([, channel]) => channel);
    const departed = this.fileRoutes.some(channel => !channels.includes(channel));
    this.fileRoutes = this.parallel ? channels : [];
    if (this.channel?.readyState === 'open' && channels.includes(this.channel)) {
      // The secondary binary channel may close before its chat heartbeat expires.
      if (departed && this.mode === 'direct') this.invalidate();
      return;
    }
    const selected = channels.find(channel => channel.readyState === 'open');
    if (this.channel === selected) return;
    this.channel = selected;
    this.rtcBurstBytes = 0;
    // Background RTC retries must not replace a healthy native or relay file channel.
    if (this.independent || this.mode === 'direct') this.invalidate();
    this.notifyStreams();
  }
  setMode(mode: ConnectionMode) {
    if (mode === this.mode) return;
    const previous = this.path;
    this.mode = mode;
    // Upgrading chat to a direct path does not change a transfer still using the same binary relay.
    if (!this.independent && previous !== this.path) this.invalidate();
    this.notifyStreams();
  }
  onInvalidated(callback: () => void) {
    this.invalidated.add(callback);
    return () => { this.invalidated.delete(callback); };
  }
  listen(transferId: string, receiver: Receiver) {
    bulkAssert(this.path === receiver.path && !this.receivers.has(transferId) && !this.streams.has(transferId)
      && this.receivers.size < BULK_LIMITS.activeFiles, 'PATH_UNAVAILABLE');
    const entry = { ...receiver, ordered: new OrderedFileRecords(receiver.record) };
    this.receivers.set(transferId, entry);
    // Cleanup for a failed epoch can arrive after a resumed download reused the same transfer id.
    return () => { if (this.receivers.get(transferId) === entry) this.receivers.delete(transferId); };
  }
  /** One authenticated port multiplexer shares the binary path without invalidating sockets on a path change. */
  listenStream(transferId: string, receiver: StreamReceiver) {
    bulkAssert(!this.streams.size && !this.receivers.has(transferId), 'RESOURCE_LIMIT');
    return this.registerStream(transferId, receiver);
  }
  /** Dedicated lounge links multiplex a bounded set of independently authorized image streams. */
  listenImage(transferId: string, receiver: StreamReceiver) {
    bulkAssert(this.streams.size < 8 && !this.receivers.size && !this.streams.has(transferId), 'RESOURCE_LIMIT');
    return this.registerStream(transferId, receiver);
  }
  private registerStream(transferId: string, receiver: StreamReceiver) {
    this.streams.set(transferId, receiver);
    return () => { if (this.streams.get(transferId) === receiver) this.streams.delete(transferId); };
  }
  private notifyStreams() { for (const stream of this.streams.values()) stream.changed(); }
  receive(bytes: Uint8Array, path: BulkPath) {
    const { header } = decodeBulkRecord(bytes);
    const stream = this.streams.get(header.transferId);
    if (stream?.epoch === header.epoch) { stream.record(bytes); return; }
    const receiver = this.receivers.get(header.transferId);
    // Delayed packets from a fenced epoch are discarded before cipher or assembly allocation.
    if (!receiver || receiver.epoch !== header.epoch || receiver.path !== path || this.path !== path) return;
    try {
      bulkAssert(bytes.length <= (receiver.recordBytes ?? BULK_LIMITS.recordBytes), 'INVALID_RECORD');
      if (this.shared && path === 'direct') receiver.ordered.accept(header.sequence, bytes);
      else receiver.record(bytes);
    }
    catch (error) { receiver.failed(error instanceof BulkError ? error : new BulkError('INTEGRITY_FAILED')); }
  }

  failTransfer(transferId: string, epoch: string, error: BulkError) {
    const receiver = this.receivers.get(transferId);
    if (!receiver || receiver.epoch !== epoch) return;
    this.receivers.delete(transferId);
    receiver.failed(error);
  }

  send(bytes: Uint8Array, path: BulkPath, signal: AbortSignal) {
    return this.sendBatch([bytes], path, signal);
  }
  async sendBatch(records: readonly Uint8Array[], path: BulkPath, signal: AbortSignal, selected?: BinaryChannel) {
    const generation = this.generation;
    bulkAssert(!signal.aborted, 'CANCELLED');
    bulkAssert(this.path === path, 'PATH_UNAVAILABLE');
    bulkAssert(records.length > 0 && records.length <= BULK_LIMITS.sendBatchRecords, 'RESOURCE_LIMIT');
    let stream = false, largest = 0;
    for (const record of records) {
      const { header } = decodeBulkRecord(record);
      if (this.streams.has(header.transferId)) stream = true;
      largest = Math.max(largest, record.length);
    }
    const file = !stream && path === 'direct' && this.parallel;
    let channel = path === 'direct' ? this.channel : undefined;
    if (file) channel = selected ?? this.nextFileChannel(largest);
    bulkAssert(largest <= recordLimit(channel), 'INVALID_RECORD');
    // Port streams stay pinned. Serialize them with file batches using that same socket,
    // leaving the other socket free even when a native transport is awaiting capacity.
    const previous = channel ? this.channelQueues.get(channel) ?? Promise.resolve() : this.outgoing;
    const sent = previous.then(async () => {
      bulkAssert(!signal.aborted, 'CANCELLED');
      bulkAssert(generation === this.generation && this.path === path, 'PATH_UNAVAILABLE');
      if (path === 'direct') bulkAssert(this.writable(channel), 'PATH_UNAVAILABLE');
      if (path === 'relay' && this.relay?.sendBatch) { await this.relay.sendBatch(records, signal); return; }
      if (channel?.sendBatch) { await channel.sendBatch(records); return; }
      for (const record of records) {
        bulkAssert(generation === this.generation, 'PATH_UNAVAILABLE');
        await this.sendRecord(record, path, signal, { generation, channel });
      }
    });
    // A failed epoch must not poison a newly negotiated transfer on the same connection.
    const ready = sent.catch(() => undefined);
    if (channel) this.channelQueues.set(channel, ready);
    else this.outgoing = ready;
    return sent;
  }
  private writable(channel?: BinaryChannel) {
    return channel?.readyState === 'open' && (this.channel === channel
      || this.active(this.first) === channel || this.active(this.second) === channel);
  }

  private async sendRecord(bytes: Uint8Array, path: BulkPath, signal: AbortSignal,
    batch: { generation: number; channel?: BinaryChannel }) {
    bulkAssert(!signal.aborted, 'CANCELLED');
    bulkAssert(this.path === path, 'PATH_UNAVAILABLE');
    if (path === 'relay') { await this.relay!.send(bytes); return; }
    const { generation, channel } = batch;
    bulkAssert(channel && this.writable(channel), 'PATH_UNAVAILABLE');
    const sharedRtc = this.shared && (this.channels.get('rtc') === channel || this.channels.get('rtc2') === channel);
    // A low-water event already gives chat a turn. When RTC drains continuously, yield once per
    // full transport window instead of interrupting an encrypted batch every few records.
    if (channel.bufferedAmount + bytes.length > BULK_LIMITS.transportHighBytes) {
      await this.waitForCapacity(channel, signal);
      this.rtcBurstBytes = 0;
    } else if (sharedRtc && this.rtcBurstBytes + bytes.length > BULK_LIMITS.transportHighBytes) {
      await yieldToChat();
      this.rtcBurstBytes = 0;
    }
    bulkAssert(!signal.aborted, 'CANCELLED');
    bulkAssert(this.generation === generation && this.path === path && this.writable(channel), 'PATH_UNAVAILABLE');
    channel.send(bytes);
    if (sharedRtc) this.rtcBurstBytes += bytes.length;
  }

  private waitForCapacity(channel: BinaryChannel, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      const finish = (error?: BulkError) => {
        unlisten(); removeInvalidation(); signal.removeEventListener('abort', abort);
        if (error) reject(error); else resolve();
      };
      const abort = () => finish(new BulkError('CANCELLED'));
      const unlisten = channel.onLow(() => finish());
      const removeInvalidation = this.onInvalidated(() => finish(new BulkError('PATH_UNAVAILABLE')));
      signal.addEventListener('abort', abort, { once: true });
      if (channel.bufferedAmount <= BULK_LIMITS.transportLowBytes) finish();
      else if (signal.aborted) abort();
    });
  }
  invalidate() {
    this.rtcBurstBytes = 0;
    this.generation += 1;
    for (const receiver of this.receivers.values()) receiver.failed(new BulkError('PATH_UNAVAILABLE'));
    this.receivers.clear();
    for (const callback of [...this.invalidated]) callback();
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.invalidate(); this.mode = 'offline';
    for (const stream of this.streams.values()) stream.closed();
    this.streams.clear();
    for (const channel of this.channels.values()) channel.close();
    this.channels.clear(); this.channel = undefined;
    this.fileRoutes = []; this.lastFile = undefined;
    this.relay?.close?.();
  }
}
