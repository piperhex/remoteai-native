import type { NativeChannel, NativePathFactory, NativePathOptions } from './nativePath';
import type { ConnectionAttempts } from './connectionAttempts';
import { DirectRetry } from './directRetry';
import { getChatPolicy } from './policy';
import {
  NATIVE_MEDIA_CLOSE_TIMEOUT_MS, NATIVE_MEDIA_OPEN_TIMEOUT_MS, type NativeMediaSession,
} from '../remote-desktop/nativeMedia';

const NATIVE_RETRY_SECONDS = 5;
const MILLISECONDS_PER_SECOND = 1000;

/** Recover native discovery independently of the authenticated session and the other direct lane. */
export class NativePathRecovery {
  private current?: NativeChannel;
  private lastAttempt = 0;
  private unconfirmedSince?: number;
  private releasingSince?: number;
  private readonly media = new Set<{ until: number }>();
  private readonly retry = new DirectRetry();
  private stopped = false;
  private expiresAt: number;

  constructor(private readonly options: NativePathOptions, private readonly create: NativePathFactory,
    private readonly attach: (channel: NativeChannel) => void, private readonly attempts?: ConnectionAttempts) {
    this.expiresAt = options.config.expiresAt;
    this.start(false);
  }

  private start(retry: boolean) {
    this.media.clear();
    this.attempts?.beginDirect(retry, 'mesh');
    this.lastAttempt = Date.now();
    let channel: NativeChannel | undefined;
    try {
      channel = this.create({ ...this.options, config: { ...this.options.config, expiresAt: this.expiresAt } });
      if (channel.readyState === 'closed') { this.attempts?.direct('negotiationFailed', 'mesh'); return; }
      this.attach(channel);
      this.current = channel;
      this.watchStartup(channel);
    } catch {
      channel?.close();
      this.current = undefined;
      this.attempts?.direct('negotiationFailed', 'mesh');
      this.options.diagnostic?.('path-state', { transport: 'mesh', state: 'failed' });
    }
  }

  private watchStartup(channel: NativeChannel) {
    if (channel.readyState === 'open') { this.retry.reset(); return; }
    let opened = false;
    channel.onOpen(() => {
      opened = true;
      if (channel === this.current) this.retry.reset();
    });
    if (this.attempts) channel.onClose(() => {
      if (!opened && !this.stopped && channel === this.current) this.attempts?.direct('negotiationFailed', 'mesh');
    });
  }

  recover(signaling: boolean, unconfirmed = false) {
    const now = Date.now();
    if (unconfirmed && !this.hasMedia) this.unconfirmedSince ??= now;
    else this.unconfirmedSince = undefined;
    if (this.stopped || !signaling || this.expiresAt <= now) return;
    if ((now - this.lastAttempt) / MILLISECONDS_PER_SECOND < this.retry.delaySeconds(NATIVE_RETRY_SECONDS)) return;
    if (this.current && this.current.readyState !== 'closed') {
      if (this.stalled(now)) this.retire(this.current, now);
      return;
    }
    // Wait for the old handle, but a hung native call must not suppress retries for the whole lease.
    if (this.releasingSince !== undefined
      && (now - this.releasingSince) / MILLISECONDS_PER_SECOND < NATIVE_RETRY_SECONDS) return;
    this.retry.restarted();
    this.start(true);
  }

  // Changing networks can strand discovery on the old interface without a close event.
  private stalled(now: number) {
    if (this.unconfirmedSince === undefined) return false;
    const elapsed = (now - Math.max(this.lastAttempt, this.unconfirmedSince)) / MILLISECONDS_PER_SECOND;
    const policy = getChatPolicy();
    return elapsed >= Math.max(policy.p2pNegotiationTimeoutSeconds, policy.p2pRetryIntervalSeconds);
  }

  private retire(channel: NativeChannel, now: number) {
    this.current = undefined;
    this.attempts?.direct('timeout', 'mesh');
    const released = channel.close();
    if (!released) return;
    this.releasingSince = now;
    const done = () => { if (this.releasingSince === now) this.releasingSince = undefined; };
    void released.then(done, done);
  }

  renew(expiresAt: number) {
    if (this.stopped || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return;
    this.expiresAt = expiresAt;
    this.current?.renew(expiresAt);
  }

  // A live view owns the engine. Pending calls only own it until the media adapter gives up.
  get hasMedia() {
    const now = Date.now();
    for (const lease of this.media) if (lease.until <= now) this.media.delete(lease);
    return this.media.size > 0;
  }

  async openMedia(viewId: string): Promise<NativeMediaSession | undefined> {
    if (this.stopped || !this.current?.openMedia) return;
    const lease = { until: Date.now() + NATIVE_MEDIA_OPEN_TIMEOUT_MS };
    this.media.add(lease);
    let session: NativeMediaSession | undefined;
    try { session = await this.current.openMedia(viewId); }
    finally { if (!session) this.media.delete(lease); }
    if (!session) return;
    lease.until = Infinity;
    const close = async () => {
      lease.until = Date.now() + NATIVE_MEDIA_CLOSE_TIMEOUT_MS;
      try { await session.close(); } finally { this.media.delete(lease); }
    };
    let closing: Promise<void> | undefined;
    return { endpoint: session.endpoint, status: () => session.status(), close: () => closing ??= close() };
  }

  get failed() { return !this.current || this.current.readyState === 'closed'; }
  close() { this.stop(); this.current?.close(); }

  // MultipathChannel owns and closes attached channels; only disable recreation here.
  stop() { this.stopped = true; }
}
