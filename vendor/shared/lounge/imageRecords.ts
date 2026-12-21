import { fromByteArray, toByteArray } from 'base64-js';
import { BULK_LIMITS, bulkAssert } from '../remote-chat/bulkLimits';
import { BULK_HEADER_BYTES, BULK_TAG_BYTES } from '../remote-chat/bulkProtocol';
import type { BulkCipher } from '../remote-chat/bulkCipher';
import { ATTACHMENT_CHUNK_BYTES, type AttachmentSink, type AttachmentSource } from './attachments';

export const IMAGE_WINDOW = BULK_LIMITS.peerRequestBytes;
const BLOCK = BULK_LIMITS.blockBytes;
const MAX_PENDING_RECORDS = 2048;
const MIN_RECORD_BYTES = 1024;
const WRITE_TARGET = ATTACHMENT_CHUNK_BYTES / 2;

export interface ImageRange {
  id: string;
  fileId: string;
  size: number;
}

export async function readImageBytes(source: AttachmentSource, offset: number, length: number) {
  const bytes = source.readBytes
    ? await source.readBytes(offset, length) : toByteArray(await source.read(offset, length));
  bulkAssert(bytes.byteLength === length, 'SOURCE_CHANGED');
  return bytes;
}

export function encryptImageBatch(cipher: BulkCipher, id: string, range: {
  offset: number; bytes: Uint8Array; recordBytes: number;
}) {
  const capacity = range.recordBytes - BULK_HEADER_BYTES - BULK_TAG_BYTES;
  bulkAssert(capacity >= MIN_RECORD_BYTES, 'PATH_UNAVAILABLE');
  const records: Uint8Array[] = [];
  let used = 0;
  while (used < range.bytes.length && records.length < BULK_LIMITS.sendBatchRecords) {
    const start = range.offset + used;
    const length = Math.min(range.bytes.length - used, capacity, BLOCK - start % BLOCK);
    records.push(cipher.encrypt({ requestId: id, block: Math.floor(start / BLOCK), offset: start % BLOCK },
      range.bytes.subarray(used, used + length)));
    used += length;
  }
  return { records, used };
}

/** Reorder only authenticated records in the current credit window while a direct path replaces a relay. */
export class ImageWriter {
  private pending = new Map<number, { offset: number; bytes: Uint8Array }>();
  private next = 1;
  private queued = 0;
  private written = 0;
  private contiguous = 0;
  private expected = 1;
  private writing?: Promise<void>;
  private stopped = false;
  limit: number;

  constructor(private readonly target: {
    range: ImageRange; sink: AttachmentSink; written: (offset: number) => void; failed: () => void;
  }) { this.limit = Math.min(IMAGE_WINDOW, target.range.size); }

  get missing() { return this.written + this.queued > this.contiguous; }

  record(cipher: BulkCipher, record: Uint8Array) {
    if (this.stopped) return;
    const packet = cipher.decryptStream(record);
    if (!packet) return;
    const { header, bytes } = packet;
    const offset = header.block * BLOCK + header.offset;
    bulkAssert(header.requestId === this.target.range.id && header.sequence >= this.expected
      && header.sequence < this.next + MAX_PENDING_RECORDS && offset >= this.contiguous
      && offset + bytes.length <= this.limit && this.queued + bytes.length <= IMAGE_WINDOW, 'INVALID_RECORD');
    this.pending.set(header.sequence, { offset, bytes });
    this.queued += bytes.length;
    while (this.pending.has(this.expected)) {
      const part = this.pending.get(this.expected++)!;
      bulkAssert(part.offset === this.contiguous, 'INVALID_RECORD');
      this.contiguous += part.bytes.length;
    }
    this.flush();
    return true;
  }

  private flush() {
    if (this.writing || !this.pending.has(this.next) || this.stopped) return;
    // Coalesce small wire records before crossing a mobile filesystem bridge. Flush a short tail
    // at the credit boundary as well, so additional credit never depends on an unwritten record.
    if (this.contiguous - this.written < WRITE_TARGET && this.contiguous < this.limit) return;
    this.writing = this.write().then(() => {
      this.writing = undefined;
      this.flush();
    }, () => {
      this.stopped = true;
      this.target.failed();
    });
  }

  private async write() {
    const { sink } = this.target;
    const parts: Uint8Array[] = [];
    let length = 0;
    while (this.next < this.expected) {
      const part = this.pending.get(this.next)!;
      if (length + part.bytes.length > ATTACHMENT_CHUNK_BYTES) break;
      this.pending.delete(this.next++);
      parts.push(part.bytes);
      length += part.bytes.length;
    }
    const bytes = new Uint8Array(length);
    let filled = 0;
    for (const part of parts) { bytes.set(part, filled); filled += part.length; }
    if (sink.writeBytes) await sink.writeBytes(bytes);
    else await sink.write(fromByteArray(bytes));
    if (this.stopped) return;
    this.written += length;
    this.queued -= length;
    this.target.written(this.written);
  }

  async stop() {
    this.stopped = true;
    this.pending.clear();
    await this.writing;
  }
}
