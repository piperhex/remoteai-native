import { ChatLink } from '../remote-chat/link';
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
interface TransferPeer { link: ChatLink; exchange: AttachmentExchange }
interface Pending {
  fileId: string;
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
  private readonly peers = new Map<string, TransferPeer>();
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
        transportVersion: 2, binaryRelay: true, attachmentRecovery: true });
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
    if (frame.type === 'attachment-locate') { void this.locate(frame); return; }
    if (frame.type === 'chat-policy') { setChatPolicy(frame.policy); return; }
    if (frame.type === 'sync-registered' || frame.type === 'auth-renewed') {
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
    if (frame.type === 'signal') void peer.link.acceptSignal(frame.payload as Signal).catch(() => this.failed());
    if (frame.type === 'sync-lease' && typeof frame.expiresAt === 'number') peer.link.renew(frame.expiresAt);
    if (frame.type === 'peer-close') { peer.exchange.close(); peer.link.close(); this.peers.delete(id); }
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
    if (frame.desktop === false && pending?.fileId !== fileId) {
      this.send({ type: 'peer-close', sessionId: id }); return;
    }
    if (this.peers.has(id) || this.peers.size >= 16 || !this.keys || typeof frame.publicKey !== 'string'
      || typeof frame.desktop !== 'boolean' || !Array.isArray(frame.iceServers)
      || typeof frame.expiresAt !== 'number') throw new Error('invalid-peer');
    const peer = {} as TransferPeer;
    peer.exchange = new AttachmentExchange({ fileId, source: () => this.options.source(fileId),
      send: message => peer.link.send(message) });
    if (frame.desktop) peer.exchange.claimSource();
    const accountFile = !!accountAttachmentRequest(fileId);
    peer.link = new ChatLink({ ...this.options.transport, sessionId: id, secret: this.keys.secret,
      publicKey: frame.publicKey, desktop: frame.desktop, transportVersion: 2,
      startOnRelay: accountFile, raceDirectOnStart: !accountFile,
      iceServers: frame.iceServers as IceServer[], signal: message => this.send(message),
      relayBuffered: () => this.socket?.bufferedAmount ?? 0, error: () => this.failed(),
      reconnectRelay: () => this.failed(), message: message => peer.exchange.receive(message), mode: () => {} });
    peer.link.renew(frame.expiresAt); peer.link.setRelayQuotaBlocked(this.quota.blocked);
    this.peers.set(id, peer);
    if (!frame.desktop && pending) {
      clearTimeout(pending.timer); pending.cleanup(); this.pending.delete(String(frame.id)); pending.resolve(peer);
    }
    // Both public keys arrived with the pair. Start the first relay round trip without waiting for a timer tick.
    peer.link.enableRelay();
    if (!frame.desktop) void peer.link.offer();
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
  async open(file: LoungeAttachment, signal?: AbortSignal): Promise<TransferPeer> {
    if (!signal?.aborted) this.retryNow();
    if (this.active && !this.ready && !signal?.aborted) await this.waitForRegistration(signal);
    const accountRequest = accountAttachmentRequest(file.id);
    if (!this.ready || (!accountRequest && !file.grant) || signal?.aborted) {
      throw new Error('client.lounge.fileUnavailable');
    }
    // A late response to a cancelled attempt must not consume the next request for the same image.
    const requestId = file.kind === 'image' && !accountRequest ? this.options.randomId() : file.id;
    return new Promise((resolve, reject) => {
      if (this.pending.has(requestId)) { reject(new Error('client.lounge.fileUnavailable')); return; }
      const cancel = () => this.reject(requestId);
      this.pending.set(requestId, { fileId: file.id, resolve, reject, timer: setTimeout(cancel, CONNECT_MS),
        cleanup: () => signal?.removeEventListener('abort', cancel) });
      signal?.addEventListener('abort', cancel, { once: true });
      try { this.send(accountRequest ?? { type: 'attachment-connect', id: requestId, grant: file.grant }); }
      catch { this.reject(requestId); }
    });
  }
  release(peer: TransferPeer) {
    for (const [id, value] of this.peers) if (value === peer) {
      try { this.send({ type: 'peer-close', sessionId: id }); } catch { /* Socket close also revokes the pair. */ }
      this.peers.delete(id);
    }
    peer.exchange.close(); peer.link.close();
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
    this.epoch++; this.ready = false;
    clearTimeout(this.retry); clearTimeout(this.renewal); clearTimeout(this.deadline);
    this.retry = undefined;
    const socket = this.socket; this.socket = undefined;
    if (socket) { socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null; socket.close(); }
    for (const peer of this.peers.values()) { peer.exchange.close(); peer.link.close(); }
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
