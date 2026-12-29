import type { IceServer } from '../remote-chat/protocol';
import type { DesktopSignal, DesktopSignalReply, DesktopStats, WatchDesktopIce } from './protocol';
import { DesktopIceExchange } from './iceExchange';
import { DesktopStatsSampler } from './stats';
import type { NativeMediaSession } from './nativeMedia';
import type { ConnectionDiagnostic } from '../remote-chat/diagnostics';
import { RtcObserver } from '../remote-chat/rtcObserver';
import { DesktopDirectRetry } from './directRetry';

const PROBE_TIMEOUT = 25_000;
const DECODE_CHECK_MS = 400;
const COMMIT_RETRY = 2000;

/** Probes exclude public relays and keep the current media connection while trying direct paths. */
export function directIceServers(servers: IceServer[]): IceServer[] {
  return servers.flatMap(server => {
    if (server.nativeMedia) return [server];
    const urls = (Array.isArray(server.urls) ? server.urls : [server.urls])
      .filter(url => /^stuns?:/i.test(url));
    return urls.length ? [{ urls }] : [];
  });
}

export interface DirectPeer {
  pc: RTCPeerConnection; stream: MediaStream; channel: RTCDataChannel; clipboard?: RTCDataChannel;
}
interface Options {
  createPeer: (configuration: RTCConfiguration) => RTCPeerConnection;
  iceServers: IceServer[];
  signal: (signal: DesktopSignal) => Promise<DesktopSignalReply>;
  watch?: WatchDesktopIce;
  activate: (peer: DirectPeer) => void;
  nativeMedia?: NativeMediaSession;
  diagnostic?: ConnectionDiagnostic;
  retry?: DesktopDirectRetry;
}
interface Probe {
  generation: number; pc: RTCPeerConnection; ice?: DesktopIceExchange;
  stream?: MediaStream; channel?: RTCDataChannel; clipboard?: RTCDataChannel;
  started: number; committing: boolean; discarding?: boolean;
  observer?: RtcObserver;
  native?: boolean;
}

/** One pending peer at most. Commit retries are idempotent: a lost reply cannot tear down a promoted peer. */
export class DesktopDirectUpgrade {
  private stopped = false;
  private route?: DesktopStats['connection'];
  private timer?: ReturnType<typeof setTimeout>;
  private probe?: Probe;
  private generation = 0;
  private readonly retry: DesktopDirectRetry;
  private busy = false;
  constructor(private readonly options: Options) { this.retry = options.retry ?? new DesktopDirectRetry(); }

  update(stats: Partial<DesktopStats>) {
    if (this.stopped) return;
    if (stats.connection && stats.connection !== this.route && !this.probe) {
      clearTimeout(this.timer); this.timer = undefined;
    }
    this.retry.update(stats.connection);
    if (stats.connection) this.route = stats.connection;
    if (!this.stopped && this.route === 'relay' && !this.timer && !this.busy && !this.probe) {
      this.schedule(() => this.start(), this.retry.delay);
    }
  }

  private schedule(run: () => Promise<void>, delay: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => { this.timer = undefined; void run(); }, delay);
  }

  private async start() {
    if (this.stopped || this.route !== 'relay') return;
    this.busy = true;
    let probe: Probe | undefined;
    try {
      const pc = this.options.createPeer({ iceServers: directIceServers(this.options.iceServers) });
      probe = { pc, generation: ++this.generation, started: Date.now(), committing: false };
      this.probe = probe; this.bind(probe);
      if (this.options.diagnostic) probe.observer = new RtcObserver(pc,
        (event, fields) => this.options.diagnostic?.(event, { ...fields, generation: probe!.generation }));
      const offer = await this.signal(probe, 'start');
      if (!this.current(probe)) return;
      if (!offer.sdp || offer.generation !== probe.generation) throw new Error('Unsupported direct upgrade');
      await pc.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
      const answer = await pc.createAnswer();
      if (!this.current(probe)) return;
      const current = probe;
      probe.ice = new DesktopIceExchange({ pc, signal: this.options.signal, watch: this.options.watch,
        target: { directUpgrade: { generation: probe.generation } }, failed: () => { void this.discard(current); } });
      await pc.setLocalDescription(answer);
      if (await probe.ice.answer(answer.sdp)) await this.checkDecodedFrame(probe);
    } catch { if (probe) await this.discard(probe); }
    finally { this.busy = false; this.update({}); }
  }

  private bind(probe: Probe) {
    const { pc } = probe;
    pc.addEventListener('track', event => {
      if (!this.current(probe)) return;
      // Do not play duplicate audio while the relay still supplies the visible stream.
      if (event.track.kind === 'audio') event.track.enabled = false;
      probe.stream ??= event.streams[0];
      if (probe.stream && !probe.stream.getTracks().some(track => track.id === event.track.id)) {
        probe.stream.addTrack(event.track);
      }
    });
    pc.addEventListener('datachannel', event => {
      if (event.channel.label === 'remote-desktop-clipboard') probe.clipboard = event.channel;
      else probe.channel = event.channel;
    });
  }

  private current(probe: Probe) { return !this.stopped && this.probe === probe && !probe.discarding; }
  private signal(probe: Probe, action: 'start' | 'commit' | 'cancel') {
    return this.options.signal({ directUpgrade: { generation: probe.generation, action }, candidates: [] });
  }

  private async checkDecodedFrame(probe: Probe) {
    if (!this.current(probe)) return;
    try {
      if (await this.ready(probe)) { await this.commit(probe); return; }
      if (!this.current(probe)) return;
      if (Date.now() - probe.started >= PROBE_TIMEOUT || ['failed', 'closed'].includes(probe.pc.connectionState)) {
        await this.discard(probe); return;
      }
      this.schedule(() => this.checkDecodedFrame(probe), DECODE_CHECK_MS);
    } catch { await this.discard(probe); }
  }

  private async ready(probe: Probe) {
    if (!probe.stream || probe.channel?.readyState !== 'open' || probe.pc.connectionState !== 'connected') return false;
    const report = await probe.pc.getStats();
    let decoded = false;
    report.forEach(value => {
      if (value.type === 'inbound-rtp' && (value.kind ?? value.mediaType) === 'video' && value.framesDecoded > 0) {
        decoded = true;
      }
    });
    const stats = new DesktopStatsSampler(this.options.nativeMedia?.endpoint).sample(report);
    probe.native = stats.nativeMedia;
    if (stats.nativeMedia && !(await this.options.nativeMedia?.status())?.direct) return false;
    return this.current(probe) && decoded && stats.connection === 'direct';
  }

  private async commit(probe: Probe) {
    probe.committing = true;
    probe.ice?.close();
    try {
      const reply = await this.signal(probe, 'commit');
      if (!this.current(probe)) return;
      if (!reply.committed || reply.generation !== probe.generation) {
        probe.committing = false; await this.discard(probe); return;
      }
      this.probe = undefined; this.route = 'direct'; this.retry.update('direct');
      probe.observer?.close();
      this.options.diagnostic?.('path-selected', {
        transport: probe.native ? 'mesh' : 'rtc', generation: probe.generation,
      });
      this.options.activate({ pc: probe.pc, stream: probe.stream!, channel: probe.channel!,
        clipboard: probe.clipboard });
    } catch {
      // The host may have committed already. Keep both peers until its acknowledgement arrives.
      this.schedule(() => this.commit(probe), COMMIT_RETRY);
    }
  }

  private async discard(probe: Probe) {
    if (!this.current(probe) || probe.committing) return;
    probe.discarding = true;
    clearTimeout(this.timer); this.timer = undefined;
    probe.ice?.close(); probe.observer?.close(); probe.pc.close();
    this.options.diagnostic?.('path-state', { transport: 'rtc', generation: probe.generation, state: 'failed' });
    try { await this.signal(probe, 'cancel'); } catch { /* Host also expires abandoned probes. */ }
    if (this.probe !== probe) return;
    this.probe = undefined; this.retry.failed();
    this.update({});
  }

  close() {
    if (this.stopped) return;
    this.retry.end();
    this.stopped = true; clearTimeout(this.timer); this.timer = undefined;
    this.probe?.ice?.close(); this.probe?.observer?.close(); this.probe?.pc.close(); this.probe = undefined;
  }
}
