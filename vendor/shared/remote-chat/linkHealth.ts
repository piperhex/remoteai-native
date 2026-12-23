import { getChatPolicy } from './policy';
import type { DirectLane } from './directPool';
import type { RouteSnapshot } from './peerEndpointObservation';

export type LinkPath = 'direct' | 'relay';
const DIRECT_TIMEOUT_SECONDS = 3;
const DIRECT_STABLE_MS = 3000;
const MILLISECONDS_PER_SECOND = 1000;
const MAX_PENDING_PROBES = 128;

export function probeExpired(path: LinkPath, since: number, now = Date.now()) {
  const seconds = path === 'direct' ? DIRECT_TIMEOUT_SECONDS : getChatPolicy().relayHeartbeatTimeoutSeconds;
  return (now - since) / MILLISECONDS_PER_SECOND >= seconds;
}

interface Probe { path: LinkPath; at: number; lane?: DirectLane; route?: RouteSnapshot }

/** Match responses to the exact connection that sent a probe, even through failover. */
export class LinkProbes {
  private readonly pending = new Map<number, Probe>();
  private serial = 0;
  private confirmed = 0;
  received = 0;

  start(path: LinkPath, lane?: DirectLane) {
    const id = ++this.serial;
    this.pending.set(id, { path, at: Date.now(), lane, route: lane?.observation.capture(lane.channel) });
    if (this.pending.size > MAX_PENDING_PROBES) this.pending.delete(this.pending.keys().next().value!);
    return id;
  }

  acknowledge(path: LinkPath, frame: Record<string, unknown>, lane?: DirectLane) {
    const id = Number(frame.id);
    const probe = this.pending.get(id);
    if (!probe || probe.path !== path || probe.lane !== lane || probeExpired(path, probe.at)) return;
    this.pending.delete(id);
    if (lane) {
      if (!lane.confirm(probe, id, frame.observedEndpoint)) return;
      this.confirmed = Math.max(this.confirmed, id);
    }
    return probe;
  }

  // A newer authenticated direct round trip supersedes a delayed standby notification.
  allowsFallback(id: unknown) {
    return typeof id === 'number' && Number.isSafeInteger(id) && id >= this.confirmed && id <= this.serial;
  }
  cancel(id: number) { this.pending.delete(id); }
  expire(now: number) {
    for (const [id, probe] of this.pending) if (probeExpired(probe.path, probe.at, now)) this.pending.delete(id);
  }
  clear(source?: LinkPath | DirectLane) {
    for (const [id, probe] of this.pending) {
      if (!source || probe.path === source || probe.lane === source) this.pending.delete(id);
    }
  }
}

/** Only replies to outstanding probes on the current channel count toward path selection. */
export class LinkHealth {
  private readonly lastReply = { direct: 0, relay: 0 };
  private relayRoundTrip = 0;
  private directReadyAt = 0;
  private firstDirect = true;

  constructor(private readonly raceDirectOnStart = false) {}

  get lastRelay() { return this.lastReply.relay; }
  directReady(now: number) { return now >= this.directReadyAt; }
  fresh(path: LinkPath) { return !!this.lastReply[path] && !probeExpired(path, this.lastReply[path]); }
  reset(path: LinkPath) { this.lastReply[path] = 0; }

  record(path: LinkPath, sentAt: number, firstReply: boolean) {
    const now = Date.now();
    const roundTrip = now - sentAt;
    this.lastReply[path] = now;
    if (path === 'relay') this.relayRoundTrip = roundTrip;
    else if (firstReply) {
      // A short attachment can finish entirely on relay during the normal stability window.
      // After a failure even a fast direct path must prove stable again to avoid oscillation.
      const faster = this.raceDirectOnStart && this.firstDirect && roundTrip < this.relayRoundTrip;
      this.directReadyAt = faster ? now : now + DIRECT_STABLE_MS;
      this.firstDirect = false;
    }
    return roundTrip;
  }
}
