import type { NativeChannel, NativePathFactory, NativePathOptions } from './nativePath';
import { DirectRetry } from './directRetry';

const NATIVE_RETRY_SECONDS = 5;
const MILLISECONDS_PER_SECOND = 1000;

/** Restart a terminated native engine without replacing healthy paths or the authenticated chat session. */
export class NativePathRecovery {
  private current?: NativeChannel;
  private lastAttempt = 0;
  private readonly retry = new DirectRetry();
  private stopped = false;
  private expiresAt: number;

  constructor(private readonly options: NativePathOptions, private readonly create: NativePathFactory,
    private readonly attach: (channel: NativeChannel) => void) {
    this.expiresAt = options.config.expiresAt;
    this.start();
  }

  private start() {
    this.lastAttempt = Date.now();
    let channel: NativeChannel | undefined;
    try {
      channel = this.create({ ...this.options, config: { ...this.options.config, expiresAt: this.expiresAt } });
      if (channel.readyState === 'closed') return;
      this.attach(channel);
      this.current = channel;
      if (channel.readyState === 'open') this.retry.reset();
      else channel.onOpen(() => { if (channel === this.current) this.retry.reset(); });
    } catch {
      channel?.close();
      this.current = undefined;
      this.options.diagnostic?.('path-state', { transport: 'mesh', state: 'failed' });
    }
  }

  recover(signaling: boolean) {
    const now = Date.now();
    if (this.stopped || !signaling || this.expiresAt <= now || (this.current && this.current.readyState !== 'closed')) {
      return;
    }
    if ((now - this.lastAttempt) / MILLISECONDS_PER_SECOND < this.retry.delaySeconds(NATIVE_RETRY_SECONDS)) return;
    this.retry.restarted();
    this.start();
  }

  renew(expiresAt: number) {
    if (this.stopped || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return;
    this.expiresAt = expiresAt;
    this.current?.renew(expiresAt);
  }

  openMedia(viewId: string) { return this.current?.openMedia?.(viewId) ?? Promise.resolve(undefined); }

  // MultipathChannel owns and closes attached channels; only disable recreation here.
  stop() { this.stopped = true; }
}
