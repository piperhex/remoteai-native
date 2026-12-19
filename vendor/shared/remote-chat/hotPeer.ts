import type { Channel, IceServer, Peer, PeerConnectionState, PeerFactory, Signal } from './protocol';
import { getChatPolicy, type ChatPolicy } from './policy';
import type { ConnectionDiagnostic } from './diagnostics';
import { MultipathChannel } from './multipathChannel';
import { NativePathRecovery } from './nativePathRecovery';
import { DirectRetry } from './directRetry';

const MILLISECONDS_PER_SECOND = 1000;
const MAX_PENDING_SIGNALS = 256;
export type RecoverySignal = Exclude<Signal, { kind: 'key' }> & { generation?: number };

/** Only the initiating client starts a new ICE generation, avoiding simultaneous offers. */
export class HotPeer {
  private peer?: Peer;
  private readonly pendingSignals: RecoverySignal[] = [];
  private generation = 0;
  private lastAttempt = 0;
  private readonly retry = new DirectRetry();
  private connectionState: PeerConnectionState = 'new';
  private established = false;
  private unhealthySince?: number;
  private closed = false;
  private readonly sessionPaths?: MultipathChannel;
  private readonly nativePath?: NativePathRecovery;
  get nativeSyncHandle() { return this.peer?.nativeSyncHandle; }
  constructor(private readonly options: {
    attempts?: import('./connectionAttempts').ConnectionAttempts;
    bulkChannel?: import('./protocol').PeerOptions['bulkChannel'];
    desktop: boolean; iceServers: IceServer[]; createPeer: PeerFactory;
    sessionId?: string; tcp?: import('./tcp/types').TcpPunchConfig;
    nativeTraversal?: import('./nativePath').NativeTraversalConfig;
    createNativePath?: import('./nativePath').NativePathFactory;
    signal: (signal: RecoverySignal) => void; channel: (channel: Channel) => void; disconnected: () => void;
    diagnostic?: ConnectionDiagnostic;
  }) {
    if (options.sessionId && options.nativeTraversal && options.createNativePath) {
      this.sessionPaths = new MultipathChannel({ disconnected: options.disconnected, diagnostic: options.diagnostic });
      options.channel(this.sessionPaths);
      this.nativePath = new NativePathRecovery({ sessionId: options.sessionId, desktop: options.desktop,
        config: options.nativeTraversal, diagnostic: options.diagnostic, bulkChannel: options.bulkChannel },
      options.createNativePath, channel => this.sessionPaths!.add(channel, 1, 'mesh'));
    }
    this.create();
  }

  private create() {
    const generation = this.generation;
    this.pendingSignals.length = 0;
    this.peer?.close();
    this.lastAttempt = Date.now();
    this.connectionState = 'new';
    this.established = false;
    this.unhealthySince = undefined;
    this.options.attempts?.beginDirect(generation > 0);
    try {
      this.peer = this.options.createPeer({
        addressAttempt: this.options.attempts && (event => {
          if (this.isCurrent(generation)) this.options.attempts?.addressAttempt(event);
        }),
        bulkChannel: this.options.bulkChannel,
        sessionId: this.options.sessionId, desktop: this.options.desktop, generation,
        tcp: this.options.tcp,
        iceServers: this.options.iceServers,
        diagnostic: (event, fields) => {
          if (this.isCurrent(generation)) this.options.diagnostic?.(event, { ...fields, generation });
        },
        signal: (signal) => {
          if (signal.kind === 'key') return;
          if (this.isCurrent(generation)) this.options.signal({ ...signal, generation });
        },
        channel: (channel) => this.attach(channel, generation),
        stateChanged: (state) => {
          if (!this.isCurrent(generation)) return;
          if (state === 'failed' && this.connectionState !== state) this.options.attempts?.direct('negotiationFailed');
          this.connectionState = state;
          this.options.diagnostic?.('peer-state', { generation, state });
        },
        disconnected: () => {
          if (this.isCurrent(generation)) this.disconnected();
        },
      });
      this.options.diagnostic?.('peer-created', { generation });
    } catch {
      this.peer = undefined;
      this.options.attempts?.direct('negotiationFailed');
      this.options.diagnostic?.('peer-create-failed', { generation });
    }
  }

  private isCurrent(generation: number) { return !this.closed && generation === this.generation; }

  private attach(channel: Channel, generation: number) {
    if (!this.isCurrent(generation)) { channel.close(); return; }
    channel.onClose(() => this.failed(generation, 'channel-closed'));
    if (this.sessionPaths) this.sessionPaths.add(channel, 0);
    else this.options.channel(channel);
  }

  private failed(generation: number, event: 'channel-closed' | 'peer-offer-failed' | 'peer-signal-failed') {
    if (!this.isCurrent(generation)) return;
    if (event !== 'channel-closed' && this.connectionState !== 'failed') {
      this.options.attempts?.direct('negotiationFailed');
    }
    this.connectionState = 'failed';
    this.options.diagnostic?.(event, { generation });
    this.disconnected();
  }

  private disconnected() {
    if (this.sessionPaths?.readyState !== 'open') this.options.disconnected();
  }

  renew(expiresAt: number) { this.nativePath?.renew(expiresAt); }
  openNativeMedia(viewId: string) { return this.nativePath?.openMedia?.(viewId) ?? Promise.resolve(undefined); }

  async offer() {
    if (this.closed) return;
    const generation = this.generation;
    try { await this.peer?.offer(); } catch { this.failed(generation, 'peer-offer-failed'); }
  }

  /** Keep negotiation ordered per generation without holding up encrypted relay or session control frames. */
  accept(signal: RecoverySignal) {
    const generation = signal.generation ?? 0;
    if (!Number.isSafeInteger(generation) || generation < 0) throw new Error('Invalid ICE generation');
    if (generation < this.generation || this.closed) return;
    if (generation > this.generation) {
      if (!this.options.desktop) return;
      this.generation = generation;
      this.create();
    }
    if (!this.peer) return;
    if (this.pendingSignals.length >= MAX_PENDING_SIGNALS) {
      this.options.diagnostic?.('candidate-rejected', { generation, reason: 'candidate-limit' });
      return;
    }
    this.pendingSignals.push(signal);
    if (this.pendingSignals.length === 1) void this.applySignals(generation);
  }

  private async applySignals(generation: number) {
    while (this.pendingSignals.length) {
      try { await this.peer?.accept(this.pendingSignals[0]); }
      catch { this.failed(generation, 'peer-signal-failed'); }
      // A new offer may have replaced a blocked peer and started its own queue.
      if (!this.isCurrent(generation)) return;
      this.pendingSignals.shift();
    }
  }

  recover(healthy: boolean, signaling: boolean) {
    this.nativePath?.recover(signaling);
    if (this.options.desktop || this.closed) return;
    if (healthy) {
      this.established = true;
      this.unhealthySince = undefined;
      this.retry.reset();
      return;
    }
    const now = Date.now();
    this.unhealthySince ??= now;
    const policy = getChatPolicy();
    // Read the live policy on every tick, including attempts started before a settings update.
    const delay = this.retry.delaySeconds(policy.p2pRetryIntervalSeconds);
    if (!signaling || (now - this.lastAttempt) / MILLISECONDS_PER_SECOND < delay
      || !this.retryReady(now, policy)) return;
    this.retry.restarted();
    this.generation += 1;
    const reason = this.retryReason();
    if (reason === 'timeout') this.options.attempts?.direct('timeout');
    this.options.diagnostic?.('peer-retry', { generation: this.generation,
      state: this.connectionState, elapsedMs: now - this.lastAttempt, reason });
    this.create();
    void this.offer();
  }

  private retryReason(): import('./diagnostics').DiagnosticFields['reason'] {
    if (!this.peer) return 'unavailable';
    if (this.connectionState === 'failed' || this.connectionState === 'closed') return 'peer-failed';
    return this.established ? 'unhealthy' : 'timeout';
  }

  private retryReady(now: number, policy: ChatPolicy) {
    if (!this.peer || this.connectionState === 'failed' || this.connectionState === 'closed') return true;
    // Compare elapsed seconds instead of creating a timer that could overflow for large settings.
    if (!this.established) {
      return (now - this.lastAttempt) / MILLISECONDS_PER_SECOND >= policy.p2pNegotiationTimeoutSeconds;
    }
    // A brief lost probe selects relay immediately, but must not tear down a recoverable peer.
    return this.unhealthySince !== undefined
      && (now - this.unhealthySince) / MILLISECONDS_PER_SECOND >= policy.p2pDisconnectGraceSeconds;
  }

  close() {
    this.closed = true;
    this.pendingSignals.length = 0;
    this.nativePath?.stop();
    this.peer?.close();
    this.sessionPaths?.close();
  }
}
