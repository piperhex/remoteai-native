import { AttachmentPair, type TransferPeer } from './attachmentPair';
import { ImageStream, type ImageDownloadOptions } from './imageStream';
import { ImageCopies } from './imageCopies';
import type { AttachmentSink } from './attachments';
import { keyPair } from '../remote-chat/cipher';
import { browserChatSocket, type ChatSocket } from '../remote-chat/client/socket';
import { chatSocketUrl, type IceServer, type Signal } from '../remote-chat/protocol';
import { RelayQuota } from '../remote-chat/relayUsage';
import { setChatPolicy } from '../remote-chat/policy';
import { AttachmentExchange } from './attachmentExchange';
import { InvalidImageGrant } from './imageGrantRenewal';
import { AttachmentInterrupted, boardAttachmentPattern, isMapAttachment, noteAttachmentPattern,
  workbookAttachmentPattern, type AttachmentSource, type LoungeAttachment } from './attachments';
import type { LoungeSyncTransport } from './syncConnection';
import { ReconnectBackoff } from '../realtime/reconnectBackoff';

const CONNECT_MS = 20_000;
const RENEW_MS = 4 * 60_000;
interface Pending {
  fileId: string; stream: boolean;
  resolve: (value: TransferPeer) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout>;
  cleanup: () => void;
}

/** Transport v2 keeps a relay available while each lounge attachment negotiates a direct path. */
export class AttachmentConnection {
  private readonly backoff: ReconnectBackoff;
  private socket?: ChatSocket;
  private keys?: ReturnType<typeof keyPair>;
  private active = false;
  private epoch = 0;
  private ready = false;
  private retry?: ReturnType<typeof setTimeout>;
  private renewal?: ReturnType<typeof setTimeout>;
  private deadline?: ReturnType<typeof setTimeout>;
  private quota = new RelayQuota();
  private readonly peers = new Map<string, AttachmentPair>();
  private streams = false;
  private copies?: ImageCopies;
  private readonly pending = new Map<string, Pending>();
  private readonly waiting = new Set<() => void>();
  constructor(private readonly options: {
    baseUrl: string; deviceId: string; transport: LoungeSyncTransport;
    randomId: () => string;
    authorize: () => Promise<{ ticket: string }>;
    source: (id: string) => Promise<AttachmentSource | undefined>;
  }) { this.backoff = new ReconnectBackoff({ initialMs: 2000, random: options.transport.retryRandom }); }
  start() { if (!this.active) { this.active = true; void this.connect(); } }
  retryNow() { if (this.active && this.retry) { this.reset(); void this.connect(); } }
  private async connect() {
    if (!this.active) return;
    const epoch = ++this.epoch;
    this.deadline = setTimeout(() => this.failed(), CONNECT_MS);
    try {
      const { ticket } = await this.options.authorize();
      if (!this.active || epoch !== this.epoch) return;
      const keys = this.options.transport.createKeyPair ? await this.options.transport.createKeyPair()
        : keyPair(this.options.transport.randomBytes);
      if (!this.active || epoch !== this.epoch) { keys.secret.fill(0); return; }
      this.keys = keys;
      const socket = (this.options.transport.createSocket ?? browserChatSocket)(chatSocketUrl(this.options.baseUrl));
      this.socket = socket;
      socket.onopen = () => this.send({ type: 'authenticate', role: 'lounge', purpose: 'attachments',
        deviceId: this.options.deviceId, accessToken: ticket, publicKey: this.keys!.publicKey,
        transportVersion: 2, binaryRelay: true, attachmentRecovery: true,
        fileBulkV1: !!socket.sendBulk, imageStreamV1: !!socket.sendBulk });
      socket.onbulk = (id, bytes) => {
        if (this.socket !== socket || this.copies?.receive(id, bytes)) return;
        this.peers.get(id)?.link.bulk?.receive(bytes, 'relay');
      };
      socket.onmessage = event => { if (this.socket === socket) this.receive(event.data); };
      socket.onclose = socket.onerror = () => { if (this.socket === socket) this.failed(); };
    } catch { if (this.active && epoch === this.epoch) this.failed(); }
  }
  private send(frame: object) {
    if (this.socket?.readyState !== 1) throw new Error('client.lounge.fileUnavailable');
    this.socket.send(JSON.stringify(frame));
  }
  private receive(data: unknown) {
    try {
      if (typeof data !== 'string' || data.length > 64 * 1024) throw new Error('invalid-frame');
      const frame = JSON.parse(data) as Record<string, unknown>;
      if (this.quota.receive(frame)) {
        for (const peer of this.peers.values()) peer.link.setRelayQuotaBlocked(this.quota.blocked);
        return;
      }
      this.control(frame);
    } catch { this.failed(); }
  }
  private control(frame: Record<string, unknown>) {
    this.copies?.control(frame);
    if (frame.type === 'attachment-locate') { void this.locate(frame); return; }
    if (frame.type === 'chat-policy') { setChatPolicy(frame.policy); return; }
    if (frame.type === 'sync-registered' || frame.type === 'auth-renewed') {
      if (frame.type === 'sync-registered') {
        this.streams = frame.imageStreamV1 === true && this.socket?.bulkAvailable === true && !!this.socket.sendBulk;
        if (this.streams) this.copies ??= new ImageCopies(this.socket!, this.options.randomId);
      }
      clearTimeout(this.deadline); clearTimeout(this.renewal); this.ready = true;
      this.backoff.reset();
      for (const resume of this.waiting) resume();
      this.renewal = setTimeout(() => void this.renew(), RENEW_MS); return;
    }
    if (frame.type === 'attachment-peer') { this.pair(frame); return; }
    if (frame.type === 'attachment-unavailable') {
      this.reject(String(frame.id), frame.reason === 'grant' ? new InvalidImageGrant('client.lounge.fileUnavailable') : undefined);
      return;
    }
    const id = String(frame.sessionId), peer = this.peers.get(id);
    if (!peer) return;
    if (frame.type === 'relay' && typeof frame.payload === 'string') peer.link.receive(frame.payload);
    if (frame.type === 'signal') {
      void peer.link.acceptSignal(frame.payload as Signal).catch(() => this.closePair(id, peer));
    }
    if (frame.type === 'sync-lease' && typeof frame.expiresAt === 'number') peer.link.renew(frame.expiresAt);
    if (frame.type === 'attachment-release') peer.release(String(frame.streamId));
    if (frame.type === 'peer-close') { peer.close(); this.peers.delete(id); }
  }
  private async locate(frame: Record<string, unknown>) {
    if (typeof frame.id !== 'string' || typeof frame.fileId !== 'string') return;
    const socket = this.socket;
    const source = await this.options.source(frame.fileId).catch(() => undefined);
    if (this.socket !== socket) return;
    try { this.send({ type: 'attachment-available', id: frame.id, available: !!source }); }
    catch { /* A disconnected socket will be registered again by the reconnect loop. */ }
  }
  private pair(frame: Record<string, unknown>) {
    const id = String(frame.sessionId), fileId = String(frame.fileId);
    const pending = this.pending.get(String(frame.id));
    const stream = frame.imageStreamV1 === true;
    const cancelled = frame.desktop === false && (pending?.fileId !== fileId || stream && !pending?.stream);
    if (cancelled && !stream) { this.send({ type: 'peer-close', sessionId: id }); return; }
    if (typeof frame.expiresAt !== 'number' || stream && !this.streams) throw new Error('invalid-peer');
    const pair = frame.reused ? this.peers.get(id) : this.createPair(id, fileId, frame);
    if (!pair) {
      if (!frame.desktop) this.reject(String(frame.id));
      this.send({ type: 'peer-close', sessionId: id });
      return;
    }
    pair.link.renew(frame.expiresAt);
    if (!frame.reused) {
      pair.link.setRelayQuotaBlocked(this.quota.blocked);
      pair.link.enableRelay();
      if (!frame.desktop) void pair.link.offer().catch(() => this.closePair(id, pair));
    }
    // The server may already have granted another stream on this new pair while the first was cancelled.
    if (cancelled) {
      this.send({ type: 'attachment-release', sessionId: id, streamId: frame.streamId });
      return;
    }
    const peer = pair.bind(frame);
    if (!frame.desktop && pending) {
      clearTimeout(pending.timer); pending.cleanup(); this.pending.delete(String(frame.id)); pending.resolve(peer);
    }
  }
  private closePair(id: string, pair: AttachmentPair) {
    if (this.peers.get(id) !== pair) return;
    this.peers.delete(id);
    pair.close();
    try { this.send({ type: 'peer-close', sessionId: id }); } catch { /* Socket close revokes all pairs. */ }
  }
  private createPair(id: string, fileId: string, frame: Record<string, unknown>) {
    if (this.peers.has(id) || this.peers.size >= 16 || !this.keys || !this.socket || typeof frame.publicKey !== 'string'
      || typeof frame.desktop !== 'boolean' || !Array.isArray(frame.iceServers)) throw new Error('invalid-peer');
    const accountFile = !!accountAttachmentRequest(fileId);
    const pair = new AttachmentPair({ ...this.options.transport, sessionId: id, secret: this.keys.secret,
      publicKey: frame.publicKey, desktop: frame.desktop, transportVersion: 2,
      socket: this.socket, source: this.options.source, binaryBulk: frame.imageStreamV1 === true,
      startOnRelay: accountFile, raceDirectOnStart: !accountFile,
      iceServers: frame.iceServers as IceServer[], signal: message => this.send(message),
      relayBuffered: () => this.socket?.bufferedAmount ?? 0, error: () => this.closePair(id, pair),
      reconnectRelay: () => this.closePair(id, pair), mode: () => {} });
    this.peers.set(id, pair);
    return pair;
  }
  // Background windows can throttle intervals. Wake all readers as soon as registration completes.
  private waitForRegistration(signal?: AbortSignal) {
    return new Promise<void>(resolve => {
      const resume = () => {
        this.waiting.delete(resume);
        clearTimeout(timer);
        signal?.removeEventListener('abort', resume);
        resolve();
      };
      const timer = setTimeout(resume, CONNECT_MS);
      this.waiting.add(resume);
      signal?.addEventListener('abort', resume, { once: true });
    });
  }
  async open(file: LoungeAttachment, signal?: AbortSignal): Promise<TransferPeer<AttachmentExchange>> {
    const peer = await this.acquire(file, signal, false);
    if (!(peer.exchange instanceof AttachmentExchange)) throw new AttachmentInterrupted();
    return { link: peer.link, exchange: peer.exchange };
  }
  async imageCopies() {
    if (this.active && !this.ready) await this.waitForRegistration();
    return this.copies;
  }
  async download(file: LoungeAttachment, sink: AttachmentSink, options: ImageDownloadOptions) {
    const peer = await this.acquire(file, options.signal, !options.legacy)
      .catch(async error => { await sink.abort(); throw error; });
    try { return await peer.exchange.download(file, sink, options); }
    finally { this.release(peer); }
  }
  private async acquire(file: LoungeAttachment, signal: AbortSignal | undefined,
    binary: boolean): Promise<TransferPeer> {
    if (!signal?.aborted) this.retryNow();
    if (this.active && !this.ready && !signal?.aborted) await this.waitForRegistration(signal);
    const accountRequest = accountAttachmentRequest(file.id);
    if (!this.ready || (!accountRequest && !file.grant) || signal?.aborted) {
      throw new Error('client.lounge.fileUnavailable');
    }
    // A late response to a cancelled attempt must not consume the next request for the same image.
    const stream = binary && this.streams && file.kind === 'image' && !accountRequest;
    const requestId = file.kind === 'image' && !accountRequest ? this.options.randomId() : file.id;
    return new Promise((resolve, reject) => {
      if (this.pending.has(requestId)) { reject(new Error('client.lounge.fileUnavailable')); return; }
      const cancel = () => this.reject(requestId);
      this.pending.set(requestId, { fileId: file.id, stream, resolve, reject, timer: setTimeout(cancel, CONNECT_MS),
        cleanup: () => signal?.removeEventListener('abort', cancel) });
      signal?.addEventListener('abort', cancel, { once: true });
      try { this.send(accountRequest ?? { type: 'attachment-connect', id: requestId, grant: file.grant,
        imageStreamV1: stream || undefined }); }
      catch { this.reject(requestId); }
    });
  }
  release(peer: TransferPeer) {
    for (const [id, pair] of this.peers) if (pair.link === peer.link) {
      if (peer.exchange instanceof ImageStream) {
        const streamId = peer.exchange.range.id;
        pair.release(streamId);
        try { this.send({ type: 'attachment-release', sessionId: id, streamId }); } catch { this.failed(); }
        return;
      }
      try { this.send({ type: 'peer-close', sessionId: id }); } catch { /* Socket close also revokes the pair. */ }
      this.peers.delete(id);
      pair.close();
    }
    peer.exchange.close();
  }
  private reject(id: string, error = new AttachmentInterrupted()) {
    const pending = this.pending.get(id);
    if (!pending) return;
    clearTimeout(pending.timer); pending.cleanup(); this.pending.delete(id);
    pending.reject(error);
  }
  private async renew() {
    const epoch = this.epoch;
    this.deadline = setTimeout(() => this.failed(), CONNECT_MS);
    try {
      const { ticket } = await this.options.authorize();
      if (this.active && epoch === this.epoch) this.send({ type: 'renew-auth', accessToken: ticket });
    } catch { if (this.active && epoch === this.epoch) this.failed(); }
  }
  private failed() {
    if (!this.active) return;
    this.reset();
    this.retry = setTimeout(() => { this.retry = undefined; void this.connect(); }, this.backoff.next());
  }
  private reset() {
    this.epoch++; this.ready = false; this.streams = false;
    this.copies?.close(); this.copies = undefined;
    clearTimeout(this.retry); clearTimeout(this.renewal); clearTimeout(this.deadline);
    this.retry = undefined;
    const socket = this.socket; this.socket = undefined;
    if (socket) {
      socket.onbulk = null;
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close();
    }
    for (const peer of this.peers.values()) peer.close();
    this.peers.clear();
    for (const id of this.pending.keys()) this.reject(id);
    this.keys?.secret.fill(0); this.keys = undefined; this.quota = new RelayQuota();
  }
  stop() {
    this.active = false;
    this.reset();
    for (const resume of this.waiting) resume();
  }
}

function accountAttachmentRequest(id: string) {
  if (isMapAttachment(id)) return { type: 'mind-map-connect', id };
  if (boardAttachmentPattern.test(id)) return { type: 'board-connect', id };
  if (workbookAttachmentPattern.test(id)) return { type: 'workbook-connect', id };
  if (noteAttachmentPattern.test(id)) return { type: 'note-connect', id };
}
