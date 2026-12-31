import { addIceCandidate } from '../remote-chat/iceCandidate';
import type { ConnectionDiagnostic } from '../remote-chat/diagnostics';
import type { DesktopSignal, DesktopSignalReply, IceTarget, WatchDesktopIce } from './protocol';

// Match the receiver and both probe negotiation windows. Only legacy hosts need empty signals.
const LEGACY_WINDOW_MS = 25_000;
const FIRST_RETRY_MS = 400;
const MAX_RETRY_MS = 2000;

interface Options {
  pc: RTCPeerConnection;
  signal: (signal: DesktopSignal) => Promise<DesktopSignalReply>;
  watch?: WatchDesktopIce;
  target?: IceTarget;
  diagnostic?: ConnectionDiagnostic;
  candidate?: (candidate: RTCIceCandidateInit) => void;
  failed: (error: unknown) => void;
}

/** Send the answer first. Host events deliver late ICE unless this host cannot subscribe. */
export class DesktopIceExchange {
  private started = false;
  private closed = false;
  private sending = false;
  private legacy = false;
  private deadline = 0;
  private retryDelay = FIRST_RETRY_MS;
  private retry?: ReturnType<typeof setTimeout>;
  private gathered = false;
  private local: RTCIceCandidateInit[] = [];
  private applying = Promise.resolve();
  private stop?: () => void;

  constructor(private readonly options: Options) {
    options.pc.addEventListener('icecandidate', this.gather);
    options.pc.addEventListener('icegatheringstatechange', this.checkGathering);
    options.pc.addEventListener('connectionstatechange', this.connected);
  }

  // Native RTC reports a state transition without the browser's terminal null candidate.
  private checkGathering = () => {
    if (this.options.pc.iceGatheringState === 'complete') this.finishGathering();
  };

  private finishGathering() {
    if (this.closed || this.gathered) return;
    this.gathered = true;
    // Expedite one legacy read. A queued local send or a signal in flight covers it too.
    this.cancelRead();
    this.retryDelay = 0;
    this.connected();
    this.flush();
  }

  private gather = (event: RTCPeerConnectionIceEvent) => {
    if (this.closed) return;
    if (!event.candidate) return this.finishGathering();
    if (this.local.length < 128) this.local.push(event.candidate.toJSON());
    this.flush();
  };

  private connected = () => {
    const { pc } = this.options;
    if (this.negotiating()) return;
    this.deadline = 0;
    this.cancelRead();
    if (this.started && !this.sending && !this.local.length && pc.connectionState === 'connected'
      && (this.gathered || pc.iceGatheringState === 'complete')) this.close();
  };

  private apply = (reply: DesktopSignalReply) => {
    if (this.closed || !Array.isArray(reply?.candidates)) return;
    const { target } = this.options;
    const generation = target?.directUpgrade?.generation ?? target?.relayStandby?.generation;
    if (generation !== undefined && reply.generation != null && generation !== reply.generation) return;
    this.applying = this.applying.then(async () => {
      for (const candidate of reply.candidates) {
        if (this.closed) return;
        if (typeof candidate?.candidate !== 'string') continue;
        this.options.candidate?.(candidate);
        await addIceCandidate(this.options.pc, candidate, this.options.diagnostic);
      }
    }).catch(this.fail);
    return this.applying;
  };

  async answer(sdp?: string) {
    if (this.closed || this.started) return false;
    this.started = true;
    this.sending = true;
    this.deadline = Date.now() + LEGACY_WINDOW_MS;
    try {
      await this.apply(await this.send(sdp));
      if (this.closed) return false;
      const { target, watch } = this.options;
      this.checkGathering();
      if (watch) {
        const stop = watch(target ?? {}, this.apply, this.useLegacy);
        if (this.closed || this.legacy) stop();
        else this.stop = stop;
      } else this.legacy = true;
      return true;
    } catch (error) { this.fail(error); return false; }
    finally { this.sending = false; this.connected(); this.flush(); }
  }

  private async send(answer?: string) {
    const target = this.options.target;
    return this.options.signal({
      answer, candidates: this.local.splice(0),
      ...(target?.directUpgrade && { directUpgrade: { ...target.directUpgrade, action: 'signal' } }),
      ...(target?.relayStandby && { relayStandby: { ...target.relayStandby, action: 'signal' } }),
    });
  }

  private useLegacy = () => {
    if (this.closed || this.legacy) return;
    this.legacy = true;
    this.stop?.();
    this.stop = undefined;
    this.flush();
  };

  private negotiating() {
    return !['connected', 'failed', 'closed'].includes(this.options.pc.connectionState);
  }

  private canRead() {
    // Some RTC stacks never report gathering completion. Bound reads from the first answer.
    return !this.closed && this.legacy && Date.now() < this.deadline && this.negotiating();
  }

  private cancelRead() {
    clearTimeout(this.retry);
    this.retry = undefined;
  }

  private scheduleRead() {
    if (!this.canRead() || this.retry !== undefined || Date.now() + this.retryDelay >= this.deadline) return;
    // Local gathering may finish before the host obtains its TURN or STUN candidate.
    this.retry = setTimeout(() => {
      this.retry = undefined;
      if (!this.canRead()) return;
      this.retryDelay = Math.min(MAX_RETRY_MS, this.retryDelay * 2);
      this.flush(true);
    }, this.retryDelay);
  }

  private flush(read = false) {
    if (this.closed || !this.started || this.sending) return;
    if (!this.local.length && !read) return this.scheduleRead();
    this.cancelRead();
    this.sending = true;
    void this.send().then(reply => {
      if (!read || this.canRead()) return this.apply(reply);
    }).catch(error => {
      if (!read || this.canRead()) this.fail(error);
    }).finally(() => {
      this.sending = false;
      this.retryDelay ||= FIRST_RETRY_MS;
      this.connected();
      this.flush();
    });
  }

  private fail = (error: unknown) => {
    if (this.closed) return;
    this.close();
    this.options.failed(error);
  };

  close() {
    if (this.closed) return;
    this.closed = true;
    this.cancelRead();
    this.options.pc.removeEventListener?.('icecandidate', this.gather);
    this.options.pc.removeEventListener?.('icegatheringstatechange', this.checkGathering);
    this.options.pc.removeEventListener?.('connectionstatechange', this.connected);
    this.local.length = 0;
    this.stop?.();
  }
}
