import { CHAT_POLICY_MESSAGE, setChatConnectionMode, setChatPolicy } from '../policy';
import { keyPair } from '../cipher';
import type { PacketCipherFactory } from '../packetCipher';
import { ChatLink } from '../link';
import { SessionClients } from './sessionClients';
import { HostIdentityError, type HostKeyVerifier } from '../trustedHost';
import { browserChatSocket, type ChatSocket } from './socket';
import { browserClientInfo, type ChatClientInfo } from './clientInfo';
import { RelayQuota, RELAY_QUOTA_MESSAGE } from '../relayUsage';
import { authorizationError, CONNECTION_ERRORS, HOST_KEYRING_REQUIRED, socketConnectionError }
  from '../connectionErrors';
import { SessionRenewal } from './sessionRenewal';
import { ReconnectBackoff } from '../../realtime/reconnectBackoff';
import { PublicEndpointObserver } from '../publicEndpointObserver';
import { ConnectionAttempts } from '../connectionAttempts';
import { FileRelay, type FileSocketFactory } from '../fileRelay';
import { MappingStreamClient } from '../../port-mapping/streamClient';
import { BULK_ERROR_EVENT } from '../bulkControl';
import { BulkError, type BulkErrorCode } from '../bulkLimits';
import {
  chatSocketUrl, parseMessage, type ConnectionMode, type IceServer, type RpcMessage, type Signal,
} from '../protocol';

export interface SessionOptions {
  loadDirectPaths?: () => Promise<import('../p2pSettings').DirectPaths | undefined>;
  retryRandom?: () => number;
  mappingStreamsEnabled?: boolean;
  registerMappingStream?: import('../../port-mapping/streamClient').MappingStreamBridge;
  binaryBulk?: boolean;
  parallelP2p?: boolean;
  bulkFailure?: (transferId: string, epoch: string, code: string) => void;
  verifyHostKey?: HostKeyVerifier;
  /** Multi-device clients publish only the visible connection's transfer mode. */
  managePolicyMode?: boolean;
  createNativePath?: import('../nativePath').NativePathFactory;
  clientInfo?: ChatClientInfo;
  createSocket?: (url: string) => ChatSocket;
  createFileSocket?: FileSocketFactory;
  deviceId: string;
  authorize: () => Promise<{ baseUrl: string; accessToken: string }>;
  renewAuthorization?: () => Promise<void>;
  randomBytes: (length: number) => Uint8Array;
  createPacketCipher?: PacketCipherFactory;
  createPacketCompression?: import('../packetCompression').PacketCompressionFactory;
  createSessionCipher?: import('../nativeSessionCipher').SessionCipherFactory;
  createKeyPair?: import('../nativeSessionCipher').KeyPairFactory;
  createPeer: (options: import('../protocol').PeerOptions) => import('../protocol').Peer;
}

const CONNECTION_TIMEOUT_MS = 30_000;
const SOCKET_CLOSE_GRACE_MS = 250;
const SESSION_UNAVAILABLE_CODE = 4004;
const MAX_RESUME_UNAVAILABLE_REPLIES = 2;

/** Exactly one authenticated signaling session, encrypted link and traversal engine per active device. */
export class ChatSession {
  readonly attempts = new ConnectionAttempts();
  readonly clients = new SessionClients((id, epoch) => this.failBulk(id, epoch, 'PATH_UNAVAILABLE'));
  get currentLink() { return this.link; }
  get nativeSync() {
    const target = this.link?.nativeSyncHandle, cipher = this.link?.nativeCipher;
    return target && cipher ? { target, cipher: cipher.handle } : undefined;
  }
  readonly mappingStreams = new MappingStreamClient({
    link: () => this.link, supported: () => this.clients.portStreams && this.options.mappingStreamsEnabled !== false,
    random: length => this.options.randomBytes(length), request: body => this.clients.streamRequest(body),
    register: options => this.options.registerMappingStream?.(options) ?? Promise.resolve(undefined),
    failed: () => this.disconnected(),
  });
  private readonly publicEndpoints = new PublicEndpointObserver(value => this.clients.publicEndpoints(value));
  private readonly quota = new RelayQuota();
  private socket?: ChatSocket;
  private socketUrl = '';
  private fileRelay?: FileRelay;
  private link?: ChatLink;
  private directPaths?: import('../p2pSettings').DirectPaths;
  private timer?: ReturnType<typeof setTimeout>;
  private connectTimer?: ReturnType<typeof setTimeout>;
  private socketErrorTimer?: ReturnType<typeof setTimeout>;
  private readonly backoff: ReconnectBackoff;
  private resumeUnavailableReplies = 0;
  private generation = 0;
  private active = false;
  private resume?: { sessionId: string; resumeToken: string };
  private sessionReady = false;
  private socketAuthenticated = false;
  private diagnosticsEnabled = false;
  private authRenewal = false;
  private authRenewalTimer?: ReturnType<typeof setTimeout>;
  private leaseTimer?: ReturnType<typeof setTimeout>;
  private grantUntil = 0;
  /** Only a live v2 grant can authorize a separate local media stream. */
  get authenticatedUntil() { return this.resume ? this.grantUntil : 0; }
  private readonly renewal = new SessionRenewal(() => this.renewAuthorization());

  constructor(private readonly options: SessionOptions) {
    this.backoff = new ReconnectBackoff({ initialMs: 1500, random: options.retryRandom });
  }

  start() {
    if (this.active) return;
    this.active = true;
    this.publishPolicyMode('connecting');
    void this.connect();
  }

  /** Foreground recovery skips socket backoff without replacing the encrypted session or pending requests. */
  retryNow() {
    if (!this.active || !this.timer) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    void this.connect();
  }

  private async connect() {
    if (!this.active) return;
    const generation = ++this.generation;
    this.attempts.resetRelayAddress();
    this.clients.stage('login');
    this.clients.retryAt(null);
    this.socketAuthenticated = false;
    this.diagnosticsEnabled = false;
    this.authRenewal = false;
    if (!this.link) this.clients.mode('connecting');
    if (generation !== this.generation || !this.active) return;
    this.connectTimer = setTimeout(() => {
      if (generation !== this.generation) return;
      this.fail(CONNECTION_ERRORS.timeout, true);
    }, CONNECTION_TIMEOUT_MS);
    try {
      const session = await this.options.authorize();
      if (!this.link && this.options.loadDirectPaths) {
        const paths = await this.options.loadDirectPaths();
        if (!this.active || generation !== this.generation) return;
        this.directPaths = paths;
      }
      if (!this.active || generation !== this.generation) return;
      this.clients.stage('computer');
      const keys = this.options.createKeyPair ? await this.options.createKeyPair() : keyPair(this.options.randomBytes);
      if (!this.active || generation !== this.generation) { keys.secret.fill(0); return; }
      const url = chatSocketUrl(session.baseUrl);
      this.socketUrl = url;
      this.attempts.openRelay(url);
      const socket = (this.options.createSocket ?? browserChatSocket)(url);
      this.socket = socket;
      this.bindSocket({ socket, keys, generation, accessToken: session.accessToken });
    } catch (error) {
      if (generation !== this.generation) return;
      const status = (error as { status?: number } | null)?.status;
      this.fail(authorizationError(error), status !== 401 && status !== 403);
    }
  }

  private bindSocket({ socket, keys, generation, accessToken }: {
    socket: ChatSocket; keys: ReturnType<typeof keyPair>; generation: number; accessToken: string;
  }) {
    socket.onopen = () => {
      if (generation !== this.generation) { socket.close(); return; }
      socket.send(JSON.stringify({ type: 'authenticate', role: 'mobile',
        accessToken, deviceId: this.options.deviceId, publicKey: keys.publicKey,
        transportVersion: 2, binaryRelay: true, fileBulkV1: true, fileConnectionV1: true,
        resume: this.resume,
        nativeTraversal: Boolean(this.options.createNativePath),
        clientInfo: this.options.clientInfo ?? browserClientInfo() }));
    };
    let incoming = Promise.resolve();
    socket.onbulk = (sessionId, bytes) => {
      if (generation !== this.generation || sessionId !== this.resume?.sessionId) return;
      this.link?.bulk?.receive(bytes, 'relay');
    };
    socket.onmessage = ({ data }: { data: unknown }) => {
      if (generation !== this.generation || typeof data !== 'string') return;
      incoming = incoming.then(() => {
        if (generation === this.generation) return this.receive(data, keys);
      }).catch((error: unknown) => {
        if (generation !== this.generation) return;
        if (error instanceof HostIdentityError) { this.active = false; this.fail(error.message); }
        else this.fail(CONNECTION_ERRORS.invalid);
      });
    };
    socket.onclose = (event) => {
      keys.secret.fill(0);
      if (generation === this.generation) {
        this.fail(socketConnectionError(event.code), this.canRecoverSocketClose(event.code));
      }
    };
    socket.onerror = () => {
      if (generation !== this.generation || this.socketErrorTimer) return;
      // Give close a chance to report the server's reason; some native sockets never emit it.
      this.socketErrorTimer = setTimeout(() => {
        if (generation === this.generation) this.fail(CONNECTION_ERRORS.network, true);
      }, SOCKET_CLOSE_GRACE_MS);
    };
  }

  private canRecoverSocketClose(code: number) {
    if (!this.resume || code !== SESSION_UNAVAILABLE_CODE) return ![4000, 4001].includes(code);
    this.resumeUnavailableReplies += 1;
    // Give the PC one retry to restore its session; a lost session needs a fresh pairing.
    if (this.resumeUnavailableReplies < MAX_RESUME_UNAVAILABLE_REPLIES) return true;
    return false;
  }

  private fail(message: string, recover = false) {
    this.attempts.relayFailed(message);
    if (recover && this.link?.resumable && this.resume) {
      this.link.setRelayAvailable(false);
      this.retrySocket();
      return;
    }
    this.clients.error(message);
    this.disconnected();
  }

  private retrySocket(immediate = false) {
    this.socketAuthenticated = false;
    clearTimeout(this.authRenewalTimer);
    this.generation += 1;
    clearTimeout(this.connectTimer);
    clearTimeout(this.socketErrorTimer);
    this.socketErrorTimer = undefined;
    const socket = this.socket;
    this.socket = undefined;
    socket?.close();
    if (immediate && this.active) {
      clearTimeout(this.timer); this.timer = undefined;
      void this.connect();
    } else this.schedule();
  }

  private lease(expiresAt: unknown) {
    if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) throw new Error('Invalid lease');
    this.grantUntil = expiresAt;
    this.link?.renew(expiresAt);
    clearTimeout(this.leaseTimer);
    this.leaseTimer = setTimeout(() => this.fail(CONNECTION_ERRORS.expired), Math.max(0, expiresAt - Date.now()));
    if (this.options.renewAuthorization) this.renewal.update(expiresAt);
  }

  private async renewAuthorization() {
    if (!this.link?.resumable || !this.sessionReady) throw new Error('Session is not ready for renewal');
    const session = this.resume;
    try { await this.options.renewAuthorization?.(); }
    catch (error) {
      if (session !== this.resume || !this.active) return;
      const status = (error as { status?: number } | null)?.status;
      if (status === 401 || status === 403) { this.fail(authorizationError(error)); return; }
      throw error;
    }
    if (session !== this.resume || !this.active || !this.resume) return;
    if (this.authRenewal && this.socketAuthenticated && this.socket?.readyState === WebSocket.OPEN) {
      const socket = this.socket;
      const credentials = await this.options.authorize();
      if (session !== this.resume || !this.active) return;
      if (socket !== this.socket) throw new Error('Connection changed during renewal');
      socket.send(JSON.stringify({ type: 'renew-auth', accessToken: credentials.accessToken }));
      clearTimeout(this.authRenewalTimer);
      this.authRenewalTimer = setTimeout(() => this.fail(CONNECTION_ERRORS.network, true), CONNECTION_TIMEOUT_MS);
      return;
    }
    // Keep the data channel, cipher and pending RPCs while authenticating a replacement coordinator socket.
    this.link?.setRelayAvailable(false);
    this.retrySocket(true);
  }

  private async receive(data: string, keys: ReturnType<typeof keyPair>) {
    const message = parseMessage(data);
    if (message.type === CHAT_POLICY_MESSAGE) {
      this.diagnosticsEnabled = message.connectionDiagnostics === 1;
      this.authRenewal = message.authRenewal === true;
      setChatPolicy(message.policy); return;
    }
    if (message.type === 'auth-renewed') { clearTimeout(this.authRenewalTimer); return; }
    if (this.receiveQuota(message)) return;
    if (message.type === 'paired' && typeof message.sessionId === 'string') {
      this.clients.stage('path');
      this.socketAuthenticated = true;
      if (message.transportVersion === 2 && typeof message.resumeToken === 'string') {
        this.resume = { sessionId: message.sessionId, resumeToken: message.resumeToken };
      }
      this.paired({ id: message.sessionId, iceServers: message.iceServers as IceServer[], keys,
        fileRelay: message.fileRelay,
        nativeTraversal: message.nativeTraversal as import('../nativePath').NativeTraversalConfig | undefined,
        transportVersion: Number(message.transportVersion) });
      if (this.resume) this.lease(message.expiresAt);
      return;
    }
    if (this.resume && message.sessionId !== this.resume.sessionId) return;
    if (message.type === 'resumed' || message.type === 'file-relay-reset') {
      this.fileRelay?.configure(message.fileRelay);
    }
    if (message.type === 'resumed' && this.resume) {
      this.socketAuthenticated = true;
      this.resumeUnavailableReplies = 0;
      this.lease(message.expiresAt);
      clearTimeout(this.connectTimer);
      this.backoff.reset();
      if (message.renewed !== true) this.link?.setRelayAvailable(true);
      return;
    }
    if (message.type === 'peer-offline') {
      this.attempts.relay('offline');
      this.link?.setRelayAvailable(false);
    }
    if (message.type === 'signal') {
      const signal = message.payload as Signal;
      const link = this.link;
      if (signal.kind === 'key') await this.options.verifyHostKey?.(String(message.sessionId), signal);
      if (link === this.link) await link?.acceptSignal(signal);
    }
    if (message.type === 'relay-ready') this.link?.enableRelay();
    if (message.type === 'relay' && typeof message.payload === 'string') this.link?.receive(message.payload);
    if (message.type === 'peer-close') {
      this.fail(message.reason === 'host-keyring' ? HOST_KEYRING_REQUIRED : CONNECTION_ERRORS.interrupted);
    }
  }

  private receiveQuota(message: Record<string, unknown>) {
    const previous = this.quota.blocked ? this.quota.reason : null;
    if (!this.quota.receive(message)) return false;
    const issue = this.quota.blocked ? this.quota.reason : null;
    if (issue !== previous) this.attempts.relay(issue ?? 'retry');
    this.link?.setRelayQuotaBlocked(this.quota.blocked);
    const fallback = this.quota.reason === 'quota' ? RELAY_QUOTA_MESSAGE : '服务器转发暂不可用，请稍后重试或使用 P2P 直连。';
    this.clients.relayIssue(issue, message.type === 'relay-quota' ? fallback : undefined);
    return true;
  }

  private paired(input: {
    fileRelay?: unknown;
    nativeTraversal?: import('../nativePath').NativeTraversalConfig;
    id: string; iceServers: IceServer[]; keys: ReturnType<typeof keyPair>; transportVersion: number;
  }) {
    if (this.link) throw new Error('Already paired');
    this.fileRelay = new FileRelay({ url: () => this.socketUrl, sessionId: input.id,
      createSocket: this.options.createFileSocket,
      fallback: { available: () => this.socket?.bulkAvailable === true,
        send: bytes => this.sendBulk(input.id, [bytes]), sendBatch: records => this.sendBulk(input.id, records) },
      record: bytes => this.link?.bulk?.receive(bytes, 'relay'), changed: () => this.link?.bulk?.relayChanged(),
      quota: data => { this.receiveQuota(JSON.parse(data)); },
    });
    // The coordinator socket may be replaced while this link stays alive. Fence callbacks by link identity.
    let link: ChatLink;
    const current = () => this.active && this.link === link && !!link;
    link = new ChatLink({
      attempts: this.attempts,
      startOnRelay: true,
      binaryBulk: this.options.binaryBulk ?? typeof document !== 'undefined',
      parallelP2p: this.options.parallelP2p,
      bulkRelay: this.fileRelay,
      sessionId: input.id, desktop: false, secret: input.keys.secret, iceServers: input.iceServers,
      transportVersion: input.transportVersion,
      reconnectRelay: () => { if (current()) this.fail(CONNECTION_ERRORS.network, true); },
      diagnosticsEnabled: () => this.diagnosticsEnabled,
      directEndpoints: value => {
        if (!current()) return;
        this.attempts.directEndpoints(value, link.directTransport);
        this.clients.directEndpoints(value);
      },
      createPeer: this.publicEndpoints.wrap(this.options.createPeer),
      directPaths: this.directPaths,
      nativeTraversal: input.nativeTraversal, createNativePath: this.options.createNativePath,
      createPacketCipher: this.options.createPacketCipher,
      createSessionCipher: this.options.createSessionCipher,
      createPacketCompression: this.options.createPacketCompression,
      signal: (frame) => {
        if (!current() || this.socket?.readyState !== WebSocket.OPEN) throw new Error('Disconnected');
        this.socket.send(JSON.stringify(frame));
      },
      relayBuffered: () => this.socket?.bufferedAmount ?? 0,
      message: message => { if (current()) this.receiveRpc(message); },
      error: message => { if (current()) this.clients.error(message); },
      mode: mode => { if (current()) this.linkMode(mode, input.transportVersion !== 2); },
    });
    this.link = link;
    this.clients.paired(input.keys.publicKey, (message, progress) => link.send(message, progress));
    this.fileRelay.configure(input.fileRelay);
    if (this.quota.blocked) this.link.setRelayQuotaBlocked(true);
    void this.link.offer();
  }

  private receiveRpc(message: RpcMessage) {
    if (message.kind === 'event') {
      const event = message.event as { method?: string; params?: Record<string, string> };
      if (event?.method === BULK_ERROR_EVENT && event.params) {
        const { transferId, epoch, code } = event.params;
        this.failBulk(transferId, epoch, code as BulkErrorCode);
        return;
      }
    }
    this.clients.receive(message);
  }

  private failBulk(transferId: string, epoch: string, code: BulkErrorCode) {
    this.link?.bulk?.failTransfer(transferId, epoch, new BulkError(code));
    this.options.bulkFailure?.(transferId, epoch, code);
  }

  private linkMode(mode: ConnectionMode, legacy: boolean) {
    if (mode === 'offline') { this.disconnected(); return; }
    this.attempts.mode(mode, this.link?.directEndpoints, this.link?.directTransport);
    this.publishPolicyMode(mode);
    this.clients.mode(mode);
    if (!this.active || (mode !== 'direct' && mode !== 'relay')) return;
    if (this.socketAuthenticated) {
      clearTimeout(this.connectTimer);
      this.backoff.reset();
    }
    this.sessionReady = true;
    this.clients.ready(legacy);
  }

  private sendBulk(sessionId: string, records: readonly Uint8Array[]) {
    if (!this.socket?.sendBulk) return Promise.reject(new BulkError('PATH_UNAVAILABLE'));
    return this.socket.sendBulk(sessionId, records);
  }

  private disconnected() {
    this.attempts.mode('offline');
    this.socketAuthenticated = false;
    this.mappingStreams.close();
    clearTimeout(this.authRenewalTimer);
    this.generation += 1;
    clearTimeout(this.timer);
    this.timer = undefined;
    clearTimeout(this.connectTimer);
    clearTimeout(this.socketErrorTimer);
    this.socketErrorTimer = undefined;
    const socket = this.socket;
    if (this.resume && socket?.readyState === WebSocket.OPEN) {
      try { socket.send(JSON.stringify({ type: 'peer-close', sessionId: this.resume.sessionId })); }
      catch { /* Logout still clears local keys and timers when the coordinator cannot be reached. */ }
    }
    this.socket = undefined;
    socket?.close();
    clearTimeout(this.leaseTimer);
    this.renewal.clear();
    this.resume = undefined;
    this.grantUntil = 0;
    this.resumeUnavailableReplies = 0;
    this.sessionReady = false;
    const link = this.link;
    this.link = undefined;
    link?.close();
    this.fileRelay?.close(); this.fileRelay = undefined;
    this.publicEndpoints.reset();
    this.clients.disconnected();
    this.publishPolicyMode('offline');
    this.schedule();
  }

  private schedule() {
    clearTimeout(this.timer);
    this.clients.retryAt(null);
    if (!this.active) return;
    const delay = this.backoff.next();
    this.clients.retryAt(Date.now() + delay);
    this.timer = setTimeout(() => { this.timer = undefined; void this.connect(); }, delay);
  }

  stop() {
    this.active = false;
    this.disconnected();
  }

  reportDiagnostic: import('../diagnostics').ConnectionDiagnostic = (event, fields) => {
    this.link?.reportDiagnostic(event, fields);
  };
  openNativeMedia = (viewId: string) => this.link?.openNativeMedia(viewId) ?? Promise.resolve(undefined);

  async confirmHostIdentity(fingerprint: string) {
    if (!this.options.verifyHostKey?.confirm) throw new Error('当前连接无法更新电脑身份。');
    await this.options.verifyHostKey.confirm(fingerprint);
  }

  private publishPolicyMode(mode: ConnectionMode) {
    if (this.options.managePolicyMode !== false) setChatConnectionMode(mode);
  }
}
