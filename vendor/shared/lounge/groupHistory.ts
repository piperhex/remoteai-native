import { randomUUID } from '../crypto/randomUUID';
import { historyKey, historyPosition, messageBytes, RECENT_BYTE_LIMIT,
  type GroupHistoryObserver, type LoungeHistoryStore } from './archive';
import type { LoungeMessage } from './types';

const MAX_BATCH_MESSAGES = 64;
// Keep lightweight identities for exact duplicate frames even after image-heavy rows leave the UI.
const MAX_RECENT_GROUP_KEYS = 512;
// A full disk can outlast a connection. Retain the newest retryable frames within both budgets.
const MAX_FAILED_MESSAGES = 512;
interface Batch { messages: LoungeMessage[]; bytes: number }
type Commit = () => Promise<LoungeMessage[]>;

/** One controller lifetime owns the pending identities and the copies needed for a manual retry. */
export class LoungeGroupHistory {
  private collecting?: Batch;
  private readonly pending = new Set<string>();
  private readonly committed = new Set<string>();
  private readonly failed = new Map<string, { message: LoungeMessage; bytes: number }>();
  private failedBytes = 0;

  private readonly observer?: GroupHistoryObserver;
  constructor(private readonly store: LoungeHistoryStore, private readonly schedule: (commit: Commit) => void) {
    if (store.saveGroup) this.observer = { id: randomUUID(), since: Date.now() };
  }

  add(message: LoungeMessage) {
    const key = historyKey(message);
    if (this.pending.has(key) || this.failed.has(key) || this.committed.has(key)) return;
    this.pending.add(key);
    const bytes = messageBytes(message);
    const batch = this.collecting;
    if (batch && batch.messages.length < MAX_BATCH_MESSAGES && batch.bytes + bytes <= RECENT_BYTE_LIMIT) {
      batch.messages.push(message);
      batch.bytes += bytes;
      return;
    }
    const next = { messages: [message], bytes };
    if (this.store.saveGroup) this.collecting = next;
    this.schedule(() => this.commit(next));
  }

  /** Only coalesce arrivals while the preceding operation is busy. Never delay the first write. */
  private async commit(batch: Batch) {
    if (this.collecting === batch) this.collecting = undefined;
    const { messages } = batch;
    try {
      let saved = messages;
      if (this.store.saveGroup && this.observer) saved = await this.store.saveGroup(messages, this.observer);
      else await this.store.save(messages[0]);
      for (const message of saved) {
        this.committed.add(historyKey(message));
        if (this.committed.size > MAX_RECENT_GROUP_KEYS) this.committed.delete(this.committed.values().next().value!);
      }
      return saved;
    } catch (error) {
      for (const message of messages) this.rememberFailure(message);
      throw error;
    } finally {
      for (const message of messages) this.pending.delete(historyKey(message));
    }
  }

  private rememberFailure(message: LoungeMessage) {
    const bytes = JSON.stringify(message).length * 2;
    this.failed.set(historyKey(message), { message, bytes });
    this.failedBytes += bytes;
    while (this.failed.size > MAX_FAILED_MESSAGES || this.failedBytes > RECENT_BYTE_LIMIT) {
      const oldest = this.failed.keys().next().value;
      if (oldest === undefined) break;
      this.forget(oldest);
    }
  }

  private forget(key: string) {
    this.failedBytes -= this.failed.get(key)?.bytes ?? 0;
    this.failed.delete(key);
  }

  retry(accepts: (message: LoungeMessage) => boolean) {
    for (const [key, { message }] of this.failed) {
      this.forget(key);
      if (accepts(message)) this.add(message);
    }
  }

  discardRemoved(accepts: (message: LoungeMessage) => boolean) {
    for (const [key, { message }] of this.failed) if (!accepts(message)) this.forget(key);
  }

  failedMessage(key: string) { return this.failed.get(key)?.message; }

  failedPositions() { return Array.from(this.failed.values(), entry => historyPosition(entry.message)); }
}
