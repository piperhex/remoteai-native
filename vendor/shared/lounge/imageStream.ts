import type { ChatLink } from '../remote-chat/link';
import type { RpcMessage } from '../remote-chat/protocol';
import type { BulkCipher } from '../remote-chat/bulkCipher';
import { BULK_LIMITS, bulkAssert } from '../remote-chat/bulkLimits';
import { ATTACHMENT_CHUNK_BYTES, AttachmentInterrupted, type AttachmentSink, type AttachmentSource,
  type LoungeAttachment } from './attachments';
import { encryptImageBatch, IMAGE_WINDOW, ImageWriter, readImageBytes, type ImageRange } from './imageRecords';

export interface ImageDownloadOptions {
  signal?: AbortSignal;
  progress?: (fraction: number) => void;
  legacy?: boolean;
}

const PROTOCOL = 'lounge-image-stream-v1';
const PATH_RECOVERY_MS = 5000;

export function imageCredit(message: RpcMessage) {
  if (message.kind !== 'request' || message.method !== 'request') return;
  const body = message.body as { protocol?: unknown; limit?: unknown } | undefined;
  if (body?.protocol === PROTOCOL && typeof body.limit === 'number' && Number.isSafeInteger(body.limit)) {
    return body.limit;
  }
}

/** One stream per grant. Only credit and failure notifications use the reliable chat lane. */
export class ImageStream {
  private readonly controller = new AbortController();
  private cipher?: BulkCipher;
  private unlisten?: () => void;
  private timer?: ReturnType<typeof setTimeout>;
  private recovery?: ReturnType<typeof setTimeout>;
  private interrupt?: () => void;
  private credit = 0;
  private offset = 0;
  private offered = 0;
  private sending = false;

  constructor(readonly range: ImageRange, private readonly link: ChatLink,
    private readonly source?: Promise<AttachmentSource | undefined>) {
    this.refresh();
  }

  private get signal() { return this.controller.signal; }
  private refresh() {
    if (this.signal.aborted) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.close(), BULK_LIMITS.stallMs);
  }
  private pathChanged(missing: boolean) {
    if (this.signal.aborted) return;
    if (missing) this.recovery ??= setTimeout(() => this.close(), PATH_RECOVERY_MS);
    else { clearTimeout(this.recovery); this.recovery = undefined; }
  }
  private async keys() {
    const { id, fileId, size } = this.range;
    const cipher = await this.link.createBulkCipher({ transferId: id, epoch: id, manifestId: `${fileId}:${size}` });
    if (this.signal.aborted) { cipher.destroy(); throw new AttachmentInterrupted(); }
    this.cipher = cipher;
    return cipher;
  }

  receive(message: RpcMessage) {
    if (this.signal.aborted) return;
    if (!this.source) {
      if (message.kind === 'response' && message.error) this.close();
      return;
    }
    const limit = imageCredit(message);
    if (!limit || limit <= this.credit || limit > this.range.size || limit > this.offered + IMAGE_WINDOW) return;
    this.credit = limit;
    this.refresh();
    if (!this.sending) void this.pump();
  }

  private async pump() {
    this.sending = true;
    try {
      const file = await this.source;
      if (this.signal.aborted) return;
      bulkAssert(file && file.size === this.range.size, 'FILE_UNAVAILABLE');
      const cipher = this.cipher ?? await this.keys();
      while (!this.signal.aborted && this.offset < this.credit) {
        const length = Math.min(this.credit - this.offset, ATTACHMENT_CHUNK_BYTES);
        const bytes = await readImageBytes(file, this.offset, length);
        await this.send(cipher, bytes);
      }
    } catch {
      if (!this.signal.aborted) {
        const frame = { kind: 'response', id: this.range.id, error: 'unavailable' } as const;
        void this.link.send(frame).catch(() => { /* A disconnected viewer retries using a fresh grant check. */ });
        this.close();
      }
    } finally { this.sending = false; }
  }

  private async send(cipher: BulkCipher, bytes: Uint8Array) {
    const bulk = this.link.bulk!;
    let used = 0;
    while (!this.signal.aborted && used < bytes.length) {
      await bulk.prepare(this.signal);
      const path = bulk.path;
      bulkAssert(path, 'PATH_UNAVAILABLE');
      const batch = encryptImageBatch(cipher, this.range.id, {
        offset: this.offset, bytes: bytes.subarray(used), recordBytes: bulk.recordBytes,
      });
      // A native bridge can deliver a whole batch before its send promise resolves.
      this.offered = this.offset + batch.used;
      try { await bulk.sendBatch(batch.records, path, this.signal); }
      catch (error) {
        // An upgrade may interrupt a partly queued batch. Resend the exact ciphertext once.
        if (this.signal.aborted || bulk.path === path) throw error;
        await bulk.prepare(this.signal);
        bulkAssert(bulk.path, 'PATH_UNAVAILABLE');
        await bulk.sendBatch(batch.records, bulk.path, this.signal);
      }
      used += batch.used;
      this.offset += batch.used;
      this.refresh();
    }
  }

  private request(limit: number) {
    void this.link.send({ kind: 'request', id: this.range.id, method: 'request', body: { protocol: PROTOCOL, limit } })
      .catch(() => this.close());
  }

  // RTC can drain its local queue long before the peer receives the bytes. Limit outstanding
  // data from the first request, including while direct and relay paths are still racing.
  private receiveWindow() {
    const bulk = this.link.bulk!;
    if (bulk.path === 'relay') return IMAGE_WINDOW;
    return bulk.streamCount > 1 ? BULK_LIMITS.transportHighBytes : BULK_LIMITS.blockBytes;
  }

  async download(file: LoungeAttachment, sink: AttachmentSink, options: ImageDownloadOptions = {}) {
    const cancel = () => this.close();
    options.signal?.addEventListener('abort', cancel, { once: true });
    let writer: ImageWriter | undefined;
    try {
      if (this.source || this.signal.aborted || options.signal?.aborted || this.range.size !== file.size
        || file.id !== this.range.fileId) throw new AttachmentInterrupted();
      const cipher = await this.keys();
      if (this.signal.aborted) throw new AttachmentInterrupted();
      await new Promise<void>((resolve, reject) => {
        this.interrupt = () => reject(new AttachmentInterrupted());
        writer = new ImageWriter({ range: this.range, sink, failed: cancel, written: offset => {
          this.refresh();
          options.progress?.(offset / file.size);
          if (offset === file.size) { resolve(); return; }
          const windowBytes = this.receiveWindow();
          if (writer!.limit < file.size && writer!.limit - offset <= windowBytes / 2) {
            writer!.limit = Math.min(file.size, offset + windowBytes);
            this.request(writer!.limit);
          }
        } });
        const bulk = this.link.bulk!;
        let path = bulk.path;
        this.unlisten = bulk.listenImage(this.range.id, {
          epoch: this.range.id, closed: cancel, changed: () => {
            // A disappearing direct channel may have dropped even the last record.
            if (path === 'direct' && bulk.path !== path) this.pathChanged(true);
            path = bulk.path;
          }, record: record => {
            try {
              if (!writer!.record(cipher, record)) return;
              this.refresh();
              this.pathChanged(writer!.missing);
            }
            catch { this.close(); }
          },
        });
        writer.limit = Math.min(file.size, this.receiveWindow());
        this.request(writer.limit);
      });
      if (this.signal.aborted) throw new AttachmentInterrupted();
      return await sink.finish();
    } catch (error) {
      await writer?.stop();
      await sink.abort();
      throw error;
    } finally {
      options.signal?.removeEventListener('abort', cancel);
      this.close();
    }
  }

  close() {
    if (this.signal.aborted) return;
    this.controller.abort();
    clearTimeout(this.timer);
    clearTimeout(this.recovery);
    this.interrupt?.();
    this.unlisten?.();
    this.cipher?.destroy();
  }
}
