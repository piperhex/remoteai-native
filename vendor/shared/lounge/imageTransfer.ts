import { AttachmentInterrupted, type AttachmentSink, type LoungeAttachment } from './attachments';
import type { AttachmentImageStore } from './attachmentCache';
import { InvalidImageGrant, type ImageGrantRenewal } from './imageGrantRenewal';
import type { LoungeMessage } from './types';

const RETRY_MS = 1000;
type Progress = (fraction: number) => void;
type CopyReader = (sink: AttachmentSink, options: { signal: AbortSignal; progress: Progress }) => Promise<string>;
interface Options {
  file: LoungeAttachment;
  message?: LoungeMessage;
  store: AttachmentImageStore;
  renewal?: ImageGrantRenewal;
  recover?(file: LoungeAttachment): Promise<CopyReader | undefined>;
  download(file: LoungeAttachment, sink: AttachmentSink, options: {
    signal: AbortSignal; progress: Progress; legacy?: boolean;
  }): Promise<string>;
}

/** Prefetch, receipts and mounted cards share one read, including its progress and any recovery. */
export class ImageTransfer {
  private readonly abort = new AbortController();
  private readonly listeners = new Set<Progress>();
  private progress = 0;
  private stored?: string;
  readonly result: Promise<string>;

  constructor(private readonly options: Options) { this.result = this.receive(); }

  watch(listener: Progress) {
    this.listeners.add(listener);
    listener(this.progress);
    return () => this.listeners.delete(listener);
  }
  get watched() { return this.listeners.size > 0; }
  cancel() { this.abort.abort(); }

  private report = (fraction: number) => {
    this.progress = fraction;
    for (const listener of this.listeners) listener(fraction);
  };

  private async receive() {
    const { store, file } = this.options;
    const unsubscribe = store.subscribe?.(file.id, uri => {
      if (this.abort.signal.aborted) return;
      this.stored = uri;
      this.cancel();
    });
    try {
      const cached = await store.get(file.id);
      if (cached) return cached;
      return await this.fetch(file);
    } catch (error) {
      if (this.stored) return this.stored;
      throw error;
    } finally {
      unsubscribe?.();
      this.listeners.clear();
    }
  }

  private async fetch(file: LoungeAttachment): Promise<string> {
    const { message, store } = this.options;
    const { signal } = this.abort;
    let renewal = this.options.renewal;
    let canRetry = !!file.grant;
    // A grant expiry and a transport failure can occur in either order. Consume each recovery at most once.
    while (!signal.aborted) {
      try { return await this.save(file, !canRetry); }
      catch (error) {
        if (signal.aborted) throw error;
        if (error instanceof InvalidImageGrant && message && renewal) {
          file = { ...file, grant: await renewal.request(message, file, signal) };
          renewal = undefined;
          continue;
        }
        if (!canRetry || !(error instanceof AttachmentInterrupted)) throw error;
        canRetry = false;
      }
      this.report(0);
      // A completed copy can be read immediately after the sender disconnects.
      const copy = await this.options.recover?.(file);
      if (copy && !signal.aborted) {
        try { return await this.save(file, false, copy); }
        catch (error) {
          if (signal.aborted) throw error;
          this.report(0); // A cache miss cannot suppress the legacy rediscovery attempt.
        }
      }
      // The message can arrive just before the sender registers its attachment connection.
      await retryDelay(signal);
      const cached = await store.get(file.id);
      if (cached) return cached;
    }
    throw new AttachmentInterrupted();
  }

  private async save(file: LoungeAttachment, legacy: boolean, copy?: CopyReader) {
    const { signal } = this.abort;
    const sink = await this.options.store.sink(file);
    if (signal.aborted) { await sink.abort(); throw new AttachmentInterrupted(); }
    const options = { signal, progress: this.report, legacy };
    const uri = copy ? await copy(sink, options) : await this.options.download(file, sink, options);
    try {
      if (signal.aborted) throw new AttachmentInterrupted();
      await this.options.store.put(file.id, uri);
    } catch (error) { await sink.abort(); throw error; }
    return uri;
  }
}

function retryDelay(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(new AttachmentInterrupted()); return; }
    const cancel = () => { clearTimeout(timer); reject(new AttachmentInterrupted()); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve(); }, RETRY_MS);
    signal.addEventListener('abort', cancel, { once: true });
  });
}
