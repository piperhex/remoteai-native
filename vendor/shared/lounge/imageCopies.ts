import { BulkCipher } from '../remote-chat/bulkCipher';
import { BULK_LIMITS } from '../remote-chat/bulkLimits';
import type { ChatSocket } from '../remote-chat/client/socket';
import { ATTACHMENT_CHUNK_BYTES, AttachmentInterrupted, type AttachmentSink, type AttachmentSource,
  type LoungeAttachment } from './attachments';
import type { ImageCopyKey } from './imagePreviewCipher';
import { encryptImageBatch, ImageWriter, readImageBytes } from './imageRecords';
import type { ImageDownloadOptions } from './imageStream';
import { sendImageRecords } from './imageRelay';

const PREFIX = 'image-copy-';
const UPLOAD_TIMEOUT = 5000;
const MAX_COPIES = 3;
const MAX_BYTES = 2 * 1024 * 1024;

interface Reader { fail(): void; record(data: Uint8Array): void }

function copyCipher(copy: ImageCopyKey, sending: boolean) {
  const unused = new Uint8Array(32);
  return new BulkCipher({ sendKey: sending ? copy.key : unused, receiveKey: sending ? unused : copy.key },
    { transferId: copy.id, epoch: copy.id });
}

/** A copy is optional, memory-only on the server, and always encrypted under a one-use key. */
export class ImageCopies {
  private offers = new Map<string, (accepted: boolean) => void>();
  private readers = new Map<string, Reader>();
  private active = 0;
  private shutdown = new AbortController();
  private get closed() { return this.shutdown.signal.aborted; }

  constructor(private readonly socket: ChatSocket, private readonly randomId: () => string) {}

  control(frame: Record<string, unknown>) {
    if (frame.type === 'image-copy-ready') this.offers.get(String(frame.id))?.(frame.accepted === true);
    if (frame.type === 'image-copy-missing') this.readers.get(String(frame.id))?.fail();
  }

  receive(session: string, bytes: Uint8Array) {
    if (!session.startsWith(PREFIX)) return false;
    this.readers.get(session.slice(PREFIX.length))?.record(bytes);
    return true;
  }

  private offer(id: string, grant: string) {
    return new Promise<boolean>(resolve => {
      const finish = (accepted: boolean) => {
        clearTimeout(timer);
        this.offers.delete(id);
        resolve(accepted);
      };
      const timer = setTimeout(() => finish(false), UPLOAD_TIMEOUT);
      this.offers.set(id, finish);
      try { this.socket.send(JSON.stringify({ type: 'image-copy-put', id, grant, copyId: id })); }
      catch { finish(false); }
    });
  }

  async upload(file: LoungeAttachment, copy: ImageCopyKey, read: () => Promise<AttachmentSource | undefined>) {
    if (this.closed || this.active >= MAX_COPIES || !file.grant || file.size > MAX_BYTES) return;
    this.active++;
    const cipher = copyCipher(copy, true);
    try {
      const [accepted, source] = await Promise.all([this.offer(copy.id, file.grant), read()]);
      if (!accepted || !source || source.size !== file.size) return;
      let offset = 0;
      while (!this.closed && offset < source.size) {
        const length = Math.min(ATTACHMENT_CHUNK_BYTES, source.size - offset);
        const bytes = await readImageBytes(source, offset, length);
        let used = 0;
        while (!this.closed && used < length) {
          const batch = encryptImageBatch(cipher, copy.id, {
            offset, bytes: bytes.subarray(used), recordBytes: BULK_LIMITS.recordBytes,
          });
          await sendImageRecords(this.socket, PREFIX + copy.id, batch.records, this.shutdown.signal);
          offset += batch.used;
          used += batch.used;
        }
      }
    } finally {
      this.active--;
      cipher.destroy();
    }
  }

  async download(file: LoungeAttachment, copy: ImageCopyKey, sink: AttachmentSink, options: ImageDownloadOptions) {
    const id = this.randomId();
    const cipher = copyCipher(copy, false);
    let writer: ImageWriter | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => this.readers.get(id)?.fail();
    options.signal?.addEventListener('abort', cancel, { once: true });
    try {
      if (this.closed || this.readers.size >= MAX_COPIES || !file.grant || file.size > MAX_BYTES
        || options.signal?.aborted) throw new AttachmentInterrupted();
      await new Promise<void>((resolve, reject) => {
        const fail = () => reject(new AttachmentInterrupted());
        const refresh = () => { clearTimeout(timer); timer = setTimeout(fail, BULK_LIMITS.stallMs); };
        writer = new ImageWriter({ range: { id: copy.id, fileId: file.id, size: file.size }, sink, failed: fail,
          written: offset => {
            options.progress?.(offset / file.size);
            if (offset === file.size) resolve();
          } });
        refresh();
        this.readers.set(id, { fail, record: data => {
          try { if (writer!.record(cipher, data)) refresh(); }
          catch { fail(); }
        } });
        this.socket.send(JSON.stringify({ type: 'image-copy-get', id, grant: file.grant, copyId: copy.id }));
      });
      if (options.signal?.aborted) throw new AttachmentInterrupted();
      return await sink.finish();
    } catch (error) {
      await writer?.stop();
      await sink.abort();
      throw error;
    } finally {
      options.signal?.removeEventListener('abort', cancel);
      clearTimeout(timer);
      cipher.destroy();
      if (this.readers.delete(id) && !this.closed) {
        try { this.socket.send(JSON.stringify({ type: 'image-copy-cancel', id })); }
        catch { /* Disconnection also releases server-side read reservations. */ }
      }
    }
  }

  close() {
    this.shutdown.abort();
    for (const resolve of this.offers.values()) resolve(false);
    for (const reader of this.readers.values()) reader.fail();
    this.readers.clear();
  }
}
