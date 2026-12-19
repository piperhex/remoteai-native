import type { ConnectionDiagnostic, DiagnosticFields } from './diagnostics';
import { candidateType } from './iceCandidate';
import { connectionEndpoint } from './connectionEndpoints';
import type { PeerOptions } from './protocol';

const PROBE_COUNTERS = ['requestsSent', 'requestsReceived', 'responsesReceived', 'bytesSent', 'bytesReceived'] as const;

interface Stat {
  id: string; type: string; selectedCandidatePairId?: string; selected?: boolean; nominated?: boolean;
  state?: string; localCandidateId?: string; remoteCandidateId?: string; candidateType?: string;
  address?: string; ip?: string; port?: number; protocol?: string; currentRoundTripTime?: number;
  requestsSent?: number; requestsReceived?: number; responsesReceived?: number;
  bytesSent?: number; bytesReceived?: number;
}

function pairAddresses(local?: Stat, remote?: Stat) {
  if (local?.candidateType === 'relay' || remote?.candidateType === 'relay') return;
  return { local: connectionEndpoint(local?.address ?? local?.ip, local?.port, local?.protocol),
    remote: connectionEndpoint(remote?.address ?? remote?.ip, remote?.port, remote?.protocol) };
}

/** Reuse existing stats snapshots, reporting each visible check only when its state changes. */
export function observeIceAttempts(report: NonNullable<PeerOptions['addressAttempt']>) {
  let previous = new Map<string, string>();
  return (stats: ReadonlyMap<string, Stat>) => {
    const current = new Map<string, string>();
    for (const item of stats.values()) {
      if (item.type !== 'candidate-pair' || (item.state !== 'in-progress' && item.state !== 'failed')) continue;
      const endpoints = pairAddresses(stats.get(item.localCandidateId ?? ''), stats.get(item.remoteCandidateId ?? ''));
      if (!endpoints?.local && !endpoints?.remote) continue;
      current.set(item.id, item.state);
      if (previous.get(item.id) === item.state) continue;
      report({ kind: item.state === 'failed' ? 'unreachable' : 'checking', endpoints });
    }
    previous = current;
  };
}

/** Return UI-only selected addresses; diagnostics still contain only candidate kinds and RTT. */
export function selectedIcePair(report: RTCStatsReport, diagnostic?: ConnectionDiagnostic,
  attempts?: ReturnType<typeof observeIceAttempts>) {
  const stats = new Map<string, Stat>();
  report.forEach(value => { const stat = value as Stat; stats.set(stat.id, stat); });
  attempts?.(stats);
  const transport = [...stats.values()].find(stat => stat.type === 'transport' && stat.selectedCandidatePairId);
  const pairs = [...stats.values()].filter(stat => stat.type === 'candidate-pair' && stat.state === 'succeeded');
  const pair = transport ? stats.get(transport.selectedCandidatePairId!)
    : pairs.find(stat => stat.selected) ?? pairs.find(stat => stat.nominated);
  if (!pair) return;
  const local = stats.get(pair.localCandidateId ?? ''), remote = stats.get(pair.remoteCandidateId ?? '');
  diagnostic?.('path-state', { transport: 'rtc', state: 'connected',
    localType: candidateType(local?.candidateType), remoteType: candidateType(remote?.candidateType),
    ipv6: Boolean(remote?.address?.includes(':')),
    rttMs: typeof pair.currentRoundTripTime === 'number' ? Math.round(pair.currentRoundTripTime * 1000) : undefined });
  return pairAddresses(local, remote);
}

/** Failed pairs are as useful as successful ones: zero responses distinguishes probing from connectivity. */
export function iceSummary(report: RTCStatsReport, diagnostic: ConnectionDiagnostic) {
  const fields = { localCandidates: 0, remoteCandidates: 0, candidatePairs: 0, failedPairs: 0, succeededPairs: 0 };
  const counters: DiagnosticFields = {};
  report.forEach(value => {
    const stat = value as Stat;
    if (stat.type === 'local-candidate') fields.localCandidates++;
    if (stat.type === 'remote-candidate') fields.remoteCandidates++;
    if (stat.type !== 'candidate-pair') return;
    fields.candidatePairs++;
    if (stat.state === 'failed') fields.failedPairs++;
    if (stat.state === 'succeeded') fields.succeededPairs++;
    for (const key of PROBE_COUNTERS) {
      const number = stat[key];
      if (typeof number === 'number' && Number.isFinite(number) && number >= 0) {
        counters[key] = (counters[key] ?? 0) + number;
      }
    }
  });
  diagnostic('ice-summary', { transport: 'rtc', ...fields, ...counters });
}
