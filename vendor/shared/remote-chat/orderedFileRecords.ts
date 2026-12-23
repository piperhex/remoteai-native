import { BULK_LIMITS, bulkAssert } from './bulkLimits';

// A file has one monotonically allocated sequence per epoch. Two reliable sockets can
// deliver adjacent batches in either order. Do not relax authentication or replay checks.
const MAX_GAP = 512;
const MAX_BYTES = BULK_LIMITS.peerRequestBytes + BULK_LIMITS.transportHighBytes;

export class OrderedFileRecords {
  private next = 1;
  private queuedBytes = 0;
  private readonly pending = new Map<number, Uint8Array>();

  constructor(private readonly deliver: (bytes: Uint8Array) => void) {}

  accept(sequence: number, bytes: Uint8Array) {
    bulkAssert(sequence >= this.next && !this.pending.has(sequence), 'REPLAY');
    if (sequence !== this.next) {
      bulkAssert(sequence - this.next <= MAX_GAP && this.queuedBytes + bytes.length <= MAX_BYTES, 'RESOURCE_LIMIT');
      this.queuedBytes += bytes.length;
      this.pending.set(sequence, bytes);
      return;
    }
    this.next++;
    this.deliver(bytes);
    for (let record = this.pending.get(this.next); record; record = this.pending.get(this.next)) {
      this.pending.delete(this.next++);
      this.queuedBytes -= record.length;
      this.deliver(record);
    }
  }
}
