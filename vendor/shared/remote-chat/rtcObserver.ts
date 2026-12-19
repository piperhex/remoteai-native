import type { ConnectionDiagnostic } from './diagnostics';
import { candidateMetadata } from './iceCandidate';
import { iceSummary, observeIceAttempts, selectedIcePair } from './rtcDiagnostics';
import { mdnsEndpoint, type ConnectionEndpoints } from './connectionEndpoints';
import type { PeerOptions } from './protocol';

const SNAPSHOT_INTERVAL_MS = 5000;

// Chromium can redact both IPs from getStats while exposing the selected pair's temporary names.
function withSelectedNames(pc: RTCPeerConnection, endpoints?: ConnectionEndpoints) {
  if (endpoints?.local && endpoints.remote) return endpoints;
  try {
    const pair = pc.sctp?.transport?.iceTransport?.getSelectedCandidatePair?.();
    if (!pair || pair.local.type === 'relay' || pair.remote.type === 'relay') return endpoints;
    const { local, remote } = pair;
    const localMdns = endpoints?.local ? undefined : mdnsEndpoint(local.address, local.port, local.protocol);
    const remoteMdns = endpoints?.remote ? undefined : mdnsEndpoint(remote.address, remote.port, remote.protocol);
    if (localMdns || remoteMdns) return { ...endpoints, localMdns, remoteMdns };
  } catch { /* Native RTC implementations can omit the browser transport API. */ }
  return endpoints;
}

/** Single-flight sampling also follows selected pair changes after ICE connects; addresses stay in memory. */
export class RtcObserver {
  private endpoints?: ConnectionEndpoints;
  private selectionRead = false;
  private closed = false;
  private pending = false;
  private refreshAfterOpen = false;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly cleanup: (() => void)[] = [];
  private readonly seenCandidates = new Set<string>();
  private readonly attempts;

  constructor(private readonly pc: RTCPeerConnection, private readonly diagnostic?: ConnectionDiagnostic,
    addressAttempt?: PeerOptions['addressAttempt']) {
    this.attempts = addressAttempt && observeIceAttempts(addressAttempt);
    this.bind('iceconnectionstatechange', () => {
      this.diagnostic?.('ice-state', { transport: 'rtc', state: pc.iceConnectionState });
      void this.snapshot();
    });
    this.bind('icegatheringstatechange', () => {
      this.diagnostic?.('ice-gathering', { transport: 'rtc', stage: pc.iceGatheringState === 'new'
        ? 'starting' : pc.iceGatheringState });
      if (pc.iceGatheringState === 'complete') void this.snapshot();
    });
    this.bind('icecandidate', event => {
      const candidate = (event as RTCPeerConnectionIceEvent).candidate;
      if (candidate) this.candidate(candidate, 'local');
    });
    this.bind('icecandidateerror', event => {
      // errorText and url can contain private addresses and TURN usernames.
      const errorCode = (event as RTCPeerConnectionIceErrorEvent).errorCode;
      this.diagnostic?.('ice-error', { transport: 'rtc', errorCode });
    });
    this.bind('connectionstatechange', () => {
      this.diagnostic?.('path-state', { transport: 'rtc', state: pc.connectionState });
      void this.snapshot();
    });
    this.timer = setInterval(() => { void this.snapshot(pc.connectionState !== 'connected'); }, SNAPSHOT_INTERVAL_MS);
  }

  get connectionEndpoints() {
    if (this.closed || this.pc.connectionState !== 'connected') return;
    // The channel may already be open while the first stats sample is still pending.
    if (this.attempts && !this.selectionRead) {
      this.selectionRead = true;
      this.endpoints = withSelectedNames(this.pc, this.endpoints);
    }
    return this.endpoints;
  }

  private bind(name: string, listener: (event: Event) => void) {
    const active = (event: Event) => { if (!this.closed) listener(event); };
    this.pc.addEventListener(name, active);
    this.cleanup.push(() => this.pc.removeEventListener?.(name, active));
  }

  candidate(candidate: RTCIceCandidateInit, direction: 'local' | 'remote') {
    if (this.closed) return;
    const fields = { transport: 'rtc' as const, direction, ...candidateMetadata(candidate) };
    const key = JSON.stringify(fields);
    if (this.seenCandidates.has(key)) return;
    this.seenCandidates.add(key);
    this.diagnostic?.('ice-candidate', fields);
  }

  channelOpened() {
    // A gathering sample taken before the channel opened may not have a selected pair yet.
    if (this.pending && this.attempts) this.refreshAfterOpen = true;
    else void this.snapshot();
  }

  async snapshot(reportDiagnostic = true) {
    if (this.closed || this.pending || !this.pc.getStats) return;
    this.pending = true;
    try {
      const report = await this.pc.getStats();
      if (this.closed) return;
      const diagnostic = reportDiagnostic ? this.diagnostic : undefined;
      if (diagnostic) iceSummary(report, diagnostic);
      this.endpoints = selectedIcePair(report, diagnostic, this.attempts);
    } catch { this.endpoints = undefined; /* Stats may be unavailable after terminal ICE failure. */ }
    finally {
      this.pending = false;
      this.selectionRead = false;
      if (this.refreshAfterOpen) {
        this.refreshAfterOpen = false;
        void this.snapshot(false);
      }
    }
  }

  close() {
    this.closed = true; clearInterval(this.timer);
    this.cleanup.forEach(remove => remove()); this.cleanup.length = 0;
  }
}
