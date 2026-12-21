import { getChatPolicy } from './policy';

export type LinkPath = 'direct' | 'relay';
const DIRECT_TIMEOUT_SECONDS = 3;
const DIRECT_STABLE_MS = 3000;
const MILLISECONDS_PER_SECOND = 1000;

export function probeExpired(path: LinkPath, since: number, now = Date.now()) {
  const seconds = path === 'direct' ? DIRECT_TIMEOUT_SECONDS : getChatPolicy().relayHeartbeatTimeoutSeconds;
  return (now - since) / MILLISECONDS_PER_SECOND >= seconds;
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
