import { addIceCandidate } from '../remote-chat/iceCandidate';
import type { ConnectionDiagnostic } from '../remote-chat/diagnostics';
import type { DesktopSignal, DesktopSignalReply, IceTarget, WatchDesktopIce } from './protocol';

interface Options {
  pc: RTCPeerConnection;
  signal: (signal: DesktopSignal) => Promise<DesktopSignalReply>;
  watch?: WatchDesktopIce;
  target?: IceTarget;
  diagnostic?: ConnectionDiagnostic;
  candidate?: (candidate: RTCIceCandidateInit) => void;
  failed: (error: unknown) => void;
}

/** Send the answer first, then only newly gathered local candidates. Host events deliver late remote ICE. */
export class DesktopIceExchange {
  private started = false;
  private closed = false;
  private sending = false;
  private legacy = false;
  private finalRead = false;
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
    if (this.options.pc.iceGatheringState !== 'complete') return;
    this.gathered = true;
    this.connected();
    this.flush();
  };

  private gather = (event: RTCPeerConnectionIceEvent) => {
    if (this.closed) return;
    if (event.candidate) {
      if (this.local.length < 128) this.local.push(event.candidate.toJSON());
    } else {
      this.gathered = true;
      this.connected();
    }
    this.flush();
  };

  private connected = () => {
    const { pc } = this.options;
    if (this.started && !this.sending && !this.local.length && pc.connectionState === 'connected'
      && (this.gathered || pc.iceGatheringState === 'complete')) this.close();
  };

  private apply = (reply: DesktopSignalReply) => {
    if (this.closed || !Array.isArray(reply?.candidates)) return;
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
    try {
      await this.apply(await this.send(sdp));
      if (this.closed) return false;
      const { pc, target, watch } = this.options;
      this.gathered ||= pc.iceGatheringState === 'complete';
      if (watch) {
        const stop = watch(target ?? {}, this.apply, () => { this.legacy = true; this.flush(); });
        if (this.closed) stop();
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

  private flush() {
    if (this.closed || !this.started || this.sending) return;
    // Older hosts can return candidates only in a signal reply. Reconcile once at end-of-gathering.
    const final = this.legacy && this.gathered && !this.finalRead;
    if (!this.local.length && !final) return;
    this.finalRead ||= final;
    this.sending = true;
    void this.send().then(this.apply).catch(this.fail).finally(() => {
      this.sending = false;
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
    this.options.pc.removeEventListener?.('icecandidate', this.gather);
    this.options.pc.removeEventListener?.('icegatheringstatechange', this.checkGathering);
    this.options.pc.removeEventListener?.('connectionstatechange', this.connected);
    this.local.length = 0;
    this.stop?.();
  }
}
