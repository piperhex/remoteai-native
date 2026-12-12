import type { DesktopSettings } from './protocol';
import type { VideoCounters } from './videoCounters';

const COMPATIBLE_WIDTH = 1920;
const MAX_INTERVAL_MS = 2000;
const STALL = { ms: 3000, intervals: 3, deliveries: 2, requests: 2 };
const STARTUP_FAILURE = { ms: 1900, intervals: 2, deliveries: 4, requests: 6 };

function observation(report: VideoCounters | undefined, width: number, time: number) {
  if (!report || !(width > 0)) return;
  const { framesDecoded, packetsReceived, packetsLost, bytesReceived, pliCount } = report;
  // Android can report zero framesReceived on MediaCodec.start failure even after handing
  // complete frames to the decoder. jitterBufferEmittedCount still records those handoffs.
  const delivered = report.jitterBufferEmittedCount ?? report.framesReceived;
  if (framesDecoded === undefined || packetsReceived === undefined || packetsLost === undefined
    || bytesReceived === undefined || pliCount === undefined || delivered === undefined) return;
  return { framesDecoded, packetsReceived, packetsLost, bytesReceived, pliCount, delivered, width, time };
}

type Observation = NonNullable<ReturnType<typeof observation>>;

function continuing(previous: Observation, current: Observation) {
  const elapsed = current.time - previous.time;
  return elapsed > 0 && elapsed <= MAX_INTERVAL_MS && current.width === previous.width
    && current.framesDecoded === previous.framesDecoded && current.packetsLost === previous.packetsLost
    && current.packetsReceived > previous.packetsReceived && current.bytesReceived > previous.bytesReceived
    && current.pliCount >= previous.pliCount && current.delivered >= previous.delivered;
}

function meets(first: Observation, current: Observation, intervals: number, threshold: typeof STALL) {
  return intervals >= threshold.intervals && current.time - first.time >= threshold.ms
    && current.delivered - first.delivered >= threshold.deliveries
    && current.pliCount - first.pliCount >= threshold.requests;
}

/** Lifetime is one viewer, including automatic reconnects. No preference or device capability is persisted. */
export class DesktopDecoderRecovery {
  private first?: Observation;
  private previous?: Observation;
  private intervals = 0;
  private limited = false;
  private hasPicture = false;
  private awaitingOutput?: number;

  constructor(private readonly visible: () => boolean = () => true) {}

  reset() {
    this.previous = this.first = undefined;
    this.intervals = 0;
  }

  rendered() {
    this.reset();
    this.hasPicture = true;
    this.awaitingOutput = undefined;
  }

  capture(settings: DesktopSettings): DesktopSettings {
    if (!this.limited || (settings.quality !== 'auto' && settings.quality !== 'original')) return settings;
    // Older hosts already understand "clear". New hosts retain adaptive scaling below the cap.
    return { ...settings, quality: 'clear', ...(settings.quality === 'auto' ? { adaptiveResolution: true } : {}) };
  }

  sample(report: VideoCounters | undefined, width: number, time: number) {
    if ((report?.framesDecoded ?? 0) > 0) this.hasPicture = true;
    if (!this.visible()) { this.reset(); return; }
    const current = observation(report, width, time);
    if (current && this.awaitingOutput !== undefined && current.framesDecoded !== this.awaitingOutput) this.rendered();
    const eligible = this.limited ? this.awaitingOutput !== undefined && width <= COMPATIBLE_WIDTH
      : width > COMPATIBLE_WIDTH;
    if (!current || !eligible) { this.reset(); return; }
    if (!this.stalled(current)) return;
    this.reset();
    if (this.limited) {
      this.awaitingOutput = undefined;
      return 'reconnect';
    }
    this.limited = true;
    this.awaitingOutput = current.framesDecoded;
    return 'limit';
  }

  private stalled(current: Observation) {
    const previous = this.previous;
    this.previous = current;
    if (!this.first || !previous || !continuing(previous, current)) {
      this.first = current;
      this.intervals = 0;
      return false;
    }
    this.intervals++;
    // Avoid repeated hardware initialization failures on a lossless stream. A replacement
    // decoder and an already running decoder both get the full window to recover.
    const startup = !this.limited && !this.hasPicture && current.framesDecoded === 0 && current.packetsLost === 0;
    return meets(this.first, current, this.intervals, STALL)
      || (startup && meets(this.first, current, this.intervals, STARTUP_FAILURE));
  }
}
