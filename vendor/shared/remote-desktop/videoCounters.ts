// Keep receiver diagnostics local to the stats consumer. Never copy an RTC report wholesale:
// it can include stream identifiers, implementation strings and references to other reports.
const counters = [
  'packetsReceived', 'packetsLost', 'bytesReceived', 'framesReceived', 'framesDecoded', 'framesDropped',
  'jitterBufferEmittedCount', 'pliCount',
  'videoPacketsReceived', 'videoBytesReceived', 'videoFramesAssembled', 'videoAssemblyDrops', 'videoAssemblyMaxMs',
  'videoKeyframesReceived', 'videoPliSent', 'videoPliSuppressed', 'audioLossPackets',
  'ipcVideoQueue', 'ipcVideoAgeMs', 'ipcVideoMaxMs', 'ipcVideoDrops',
  'decoderResets', 'decoderDrops', 'decoderQueue', 'decoderQueuePeak', 'decoderQueueAgeMs', 'decoderQueueMaxMs',
  'decoderInFlight', 'keyframeWaitMs', 'outputWrites', 'outputDrops',
  'framesPresented', 'presentedFps', 'presentationDrops', 'activeFreezeCount', 'maxActiveGapMs',
] as const;

export type VideoCounters = Partial<Record<typeof counters[number], number>> & { waitingForKeyframe?: boolean };

export function videoCounters(report: Record<string, unknown>): VideoCounters {
  const result: VideoCounters = {};
  for (const key of counters) {
    const value = report[key];
    if (typeof value === 'number' && Number.isFinite(value)) result[key] = value;
  }
  if (typeof report.waitingForKeyframe === 'boolean') result.waitingForKeyframe = report.waitingForKeyframe;
  return result;
}
