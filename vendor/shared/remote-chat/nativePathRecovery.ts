import type { NativeChannel, NativePathFactory, NativePathOptions } from './nativePath';
import type { ConnectionAttempts } from './connectionAttempts';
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
    private readonly attach: (channel: NativeChannel) => void, private readonly attempts?: ConnectionAttempts) {
    this.expiresAt = options.config.expiresAt;
    this.start(false);
  }

  private start(retry: boolean) {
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

  recover(signaling: boolean) {
    const now = Date.now();
    if (this.stopped || !signaling || this.expiresAt <= now || (this.current && this.current.readyState !== 'closed')) {
      return;
    }
    if ((now - this.lastAttempt) / MILLISECONDS_PER_SECOND < this.retry.delaySeconds(NATIVE_RETRY_SECONDS)) return;
    this.retry.restarted();
    this.start(true);
  }

  renew(expiresAt: number) {
    if (this.stopped || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return;
    this.expiresAt = expiresAt;
    this.current?.renew(expiresAt);
  }

  openMedia(viewId: string) { return this.current?.openMedia?.(viewId) ?? Promise.resolve(undefined); }

  get failed() { return !this.current || this.current.readyState === 'closed'; }
  close() { this.stop(); this.current?.close(); }

  // MultipathChannel owns and closes attached channels; only disable recreation here.
  stop() { this.stopped = true; }
}
