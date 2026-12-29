import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { keyPair } from '../../../vendor/shared/remote-chat/cipher';
import { SessionRenewal } from '../../../vendor/shared/remote-chat/client/sessionRenewal';
import { ChatLink } from '../../../vendor/shared/remote-chat/link';
import { parseMessage, type IceServer, type PeerFactory, type RpcMessage,
  type Signal } from '../../../vendor/shared/remote-chat/protocol';
import { DeviceStatusConnection } from '../../../vendor/shared/realtime/deviceStatusConnection';
import { TABLET_RECEIVER, tabletErrorKey } from '../../../vendor/shared/remote-desktop/tablet';
import { TabletInvitations, type DisplaySession } from './tabletInvitations';

interface Options {
  url: string;
  deviceId: string;
  token: () => string;
  refresh: () => Promise<void>;
  identity: Uint8Array;
  random: (n: number) => Uint8Array;
  createPeer: PeerFactory;
  display: (session?: DisplaySession) => void;
  capabilities: ConstructorParameters<typeof TabletInvitations>[0]['capabilities'];
}
type Peer = {
  link: ChatLink; resumeToken: string; until: number; pending: boolean;
  timer?: ReturnType<typeof setTimeout>; renewal: SessionRenewal;
};

/** The coordinator's 'desktop' role denotes the receiving socket for an owned device ID.
 * It has no command, assistance, chat history or normal remote desktop handlers. */
export class TabletChannel {
  private readonly socket: DeviceStatusConnection;
  private readonly invitations: TabletInvitations;
  private readonly peers = new Map<string, Peer>();
  private foreground = false;
  private active = false;
  private renewable = false;
  private registered = false;

  constructor(private readonly options: Options) {
    this.invitations = new TabletInvitations({
      deviceId: options.deviceId, capabilities: options.capabilities,
      available: () => this.active && this.foreground && this.registered,
      display: session => {
        if (this.active) options.display(session);
        this.visibility();
      },
    });
    this.socket = new DeviceStatusConnection({
      url: options.url,
      subscribe: () => JSON.stringify({
        type: 'authenticate', role: 'desktop', transportVersion: 2,
        deviceId: options.deviceId, accessToken: options.token(),
        sessions: Array.from(this.peers, ([sessionId, peer]) => ({ sessionId, resumeToken: peer.resumeToken })),
      }),
      recoverAuthentication: options.refresh,
      message: data => {
        if (typeof data !== 'string') return false;
        try { return this.receive(parseMessage(data)); }
        catch { this.socket.reconnect(); return false; }
      },
      disconnected: () => {
        this.registered = false;
        for (const peer of this.peers.values()) peer.link.setRelayAvailable(false);
      },
      failed: code => {
        if (code === 4000 || code === 4001) this.reset();
      },
    });
  }

  start(foreground: boolean) {
    this.active = true;
    this.foreground = foreground;
    this.visibility();
    this.socket.start();
  }
  setForeground(value: boolean) { this.foreground = value; this.visibility(); }
  private visibility() { this.socket.setForeground(this.foreground || this.invitations.occupied); }
  private send(value: object) {
    if (!this.socket.send(JSON.stringify(value))) throw new Error('lost');
  }
  private receive(message: Record<string, unknown>) {
    if (message.type === 'registered') { this.registered = true; return true; }
    if (message.type === 'chat-policy') this.renewable = message.authRenewal === true;
    const id = message.sessionId;
    if (typeof id !== 'string') return false;
    if (message.type === 'peer-open') { this.open(id, message); return false; }
    const peer = this.peers.get(id);
    if (!peer) return false;
    if (message.type === 'signal') {
      void peer.link.acceptSignal(message.payload as Signal).catch(() => this.drop(id));
    }
    if (message.type === 'relay' && typeof message.payload === 'string') peer.link.receive(message.payload);
    if (message.type === 'relay-ready') peer.link.enableRelay();
    if (message.type === 'peer-offline') peer.link.setRelayAvailable(false);
    if (message.type === 'peer-close') this.drop(id, false);
    if (message.type === 'resumed') {
      this.lease(id, peer, Number(message.expiresAt));
      if (message.renewed !== true) peer.link.setRelayAvailable(true);
    }
    return false;
  }

  private open(id: string, message: Record<string, unknown>) {
    const until = Number(message.expiresAt);
    if (this.peers.has(id)) return;
    if (!this.foreground || !this.registered || this.peers.size >= 3 || message.assistanceId !== undefined
      || message.transportVersion !== 2 || typeof message.resumeToken !== 'string'
      || typeof message.publicKey !== 'string' || !Number.isSafeInteger(until) || until <= Date.now()) {
      this.send({ type: 'peer-close', sessionId: id });
      return;
    }
    const keys = keyPair(this.options.random);
    const link = new ChatLink({
      desktop: true, transportVersion: 2, startOnRelay: true, sessionId: id,
      secret: keys.secret, publicKey: message.publicKey,
      iceServers: (message.iceServers ?? []) as IceServer[],
      createPeer: this.options.createPeer, signal: frame => this.send(frame), relayBuffered: () => 0,
      mode: mode => { if (mode === 'offline') this.drop(id); },
      error: () => this.drop(id),
      message: request => { void this.handle(id, request); },
    });
    keys.secret.fill(0);
    const peer: Peer = {
      link, resumeToken: message.resumeToken, until, pending: false,
      renewal: new SessionRenewal(async () => {
        await this.options.refresh();
        if (this.peers.get(id) !== peer || !this.active) return;
        if (!this.renewable) return this.socket.reconnect();
        this.send({ type: 'renew-auth', accessToken: this.options.token() });
      }),
    };
    this.peers.set(id, peer);
    this.lease(id, peer, until);
    const bytes = utf8ToBytes(`codex-switch-host-v1:${id}:${keys.publicKey}`);
    const identity = { key: bytesToHex(ed25519.getPublicKey(this.options.identity)),
      signature: bytesToHex(ed25519.sign(bytes, this.options.identity)) };
    this.send({ type: 'signal', sessionId: id, payload: { kind: 'key', key: keys.publicKey, identity } });
    link.enableRelay();
  }

  private lease(id: string, peer: Peer, until: number) {
    if (!Number.isSafeInteger(until) || until <= Date.now()) return this.drop(id);
    peer.until = until;
    peer.link.renew(until);
    peer.renewal.update(until);
    clearTimeout(peer.timer);
    peer.timer = setTimeout(() => this.drop(id), Math.min(2 ** 31 - 1, until - Date.now()));
  }

  private async handle(id: string, request: RpcMessage) {
    const peer = this.peers.get(id);
    if (!peer || request.kind !== 'request') return;
    if (peer.pending) return this.drop(id);
    peer.pending = true;
    let response: RpcMessage;
    try {
      const data = await this.invitations.request(id, request, () => this.peers.get(id)?.until ?? 0);
      response = { kind: 'response', id: request.id, data };
    } catch (cause) {
      response = { kind: 'response', id: request.id, error: tabletErrorKey(cause) };
    } finally { peer.pending = false; }
    if (this.peers.get(id) === peer) await peer.link.send(response).catch(() => this.drop(id));
  }

  close(error?: string) {
    const current = this.invitations.close();
    if (!current) return;
    const peer = this.peers.get(current.peer);
    const event = { method: TABLET_RECEIVER, id: current.stream.id, error };
    if (peer) void peer.link.send({ kind: 'event', event }).catch(() => this.drop(current.peer));
  }

  private drop(id: string, notify = true) {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    clearTimeout(peer.timer);
    peer.renewal.clear();
    peer.link.close();
    this.invitations.release(id);
    if (notify && this.registered) this.socket.send(JSON.stringify({ type: 'peer-close', sessionId: id }));
  }
  private reset() { for (const id of this.peers.keys()) this.drop(id, false); }
  stop() {
    this.active = false;
    this.socket.stop();
    this.reset();
    this.options.identity.fill(0);
  }
}
