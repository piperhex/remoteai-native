import { historyKey, type HistoryCursor, type LoungeHistoryStore } from './archive';
import { messageConversation } from './contacts';
import { mergeDelivery, receiptRank } from './delivery';
import { parseMessage, type LoungeMessage } from './types';
import { INVALID_GROUP_RECEIPT } from './groupReceipts';
import { parseDeletionPage, type LoungeDeletionPage } from './deletions';
import { parseHistoryRemovalPage, type HistoryRemovalAccess, type HistoryRemovalPage } from './historyRemovals';

export const SYNC_PAGE_SIZE = 25;
export interface HistoryEntry {
  key: string; conversation: string; generation: number; status: string; readers?: string[];
  messageStored?: true;
  groupReceiptError?: typeof INVALID_GROUP_RECEIPT;
}
export interface HistoryManifest {
  entries: HistoryEntry[]; next?: HistoryCursor; deletions?: LoungeDeletionPage; removals?: HistoryRemovalPage;
}
export interface HistorySyncAccess {
  generations: (peers: string[]) => Promise<Record<string, number>>;
}

export function syncEntry(message: LoungeMessage): HistoryEntry {
  return { key: historyKey(message), conversation: message.conversation ?? '', generation: message.generation ?? 0,
    status: message.delivery?.status ?? '', readers: message.delivery?.readers?.map(reader => reader.id),
    ...(message.delivery?.messageStored ? { messageStored: true } : {}),
    groupReceiptError: message.delivery?.groupReceiptError };
}

export function validHistoryKey(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 200) return false;
  try {
    const parts: unknown = JSON.parse(value);
    return Array.isArray(parts) && parts.length === 2 && parts.every(part =>
      typeof part === 'string' && part.length > 0 && part.length <= 80) && JSON.stringify(parts) === value;
  } catch { return false; }
}

export function historyCursor(value: unknown): HistoryCursor | undefined {
  if (value === undefined) return;
  if (!value || typeof value !== 'object') throw new Error('invalid-history-cursor');
  const cursor = value as HistoryCursor;
  if (!Number.isSafeInteger(cursor.time) || !validHistoryKey(cursor.key)) throw new Error('invalid-history-cursor');
  return { time: cursor.time, key: cursor.key };
}

export function parseManifest(value: unknown): HistoryManifest {
  if (!value || typeof value !== 'object') throw new Error('invalid-history-manifest');
  const manifest = value as HistoryManifest;
  if (!Array.isArray(manifest.entries) || manifest.entries.length > SYNC_PAGE_SIZE) {
    throw new Error('invalid-history-manifest');
  }
  for (const entry of manifest.entries) {
    if (!entry || !validHistoryKey(entry.key) || typeof entry.conversation !== 'string'
      || entry.conversation.length > 80 || !Number.isSafeInteger(entry.generation) || entry.generation < 0
      || entry.groupReceiptError !== undefined && entry.groupReceiptError !== INVALID_GROUP_RECEIPT
      || !['', 'pending', 'rejected', 'delivered', 'read'].includes(entry.status)) {
      throw new Error('invalid-history-entry');
    }
    if (entry.readers !== undefined && (!Array.isArray(entry.readers)
      || entry.readers.some(id => typeof id !== 'string' || !id || id.length > 80))) {
      throw new Error('invalid-history-entry');
    }
  }
  return { entries: manifest.entries, next: historyCursor(manifest.next),
    ...(manifest.deletions ? { deletions: parseDeletionPage(manifest.deletions) } : {}),
    ...(manifest.removals ? { removals: parseHistoryRemovalPage(manifest.removals) } : {}) };
}

/** Validates ownership again inside the encrypted channel; remote fields never choose a local account/archive. */
export function syncMessage(value: unknown, owner: string): LoungeMessage | undefined {
  const message = parseMessage(value);
  if (!message || !validHistoryKey(historyKey(message))) return;
  if (message.recipient && message.sender.id !== owner && message.recipient.id !== owner) return;
  const conversation = messageConversation(message, owner);
  const delivery = message.delivery;
  if (!message.recipient) return { ...message, conversation: undefined,
    delivery: message.groupReceipt && delivery ? { ...delivery, imagesStored: undefined, retry: false,
      direction: message.sender.id === owner ? 'outgoing' : 'incoming',
      readers: message.sender.id === owner ? delivery.readers : undefined } : undefined };
  const direction = message.sender.id === owner ? 'outgoing' : 'incoming';
  const status = direction === 'incoming' && delivery?.status === 'rejected' ? 'delivered' : delivery?.status ?? 'delivered';
  // Only the originating device owns its outbox and receipt retry jobs.
  return { ...message, conversation, delivery: { direction, status, retry: false,
    ...(direction === 'outgoing' && delivery?.messageStored ? { messageStored: true } : {}),
    confirmed: direction === 'incoming' && (status === 'read' || status === 'delivered') ? status : undefined } };
}

export class SyncArchive {
  constructor(private readonly options: {
    owner: string; store: LoungeHistoryStore; flush: () => Promise<void>;
    restored: (messages: LoungeMessage[]) => void; current: () => boolean;
    accept: (message: LoungeMessage) => boolean;
    removals?: HistoryRemovalAccess;
    deletions?: { page: (after?: string) => LoungeDeletionPage;
      apply: (entries: Record<string, number>) => Promise<void> };
  }) {}

  async manifest(before?: HistoryCursor): Promise<HistoryManifest> {
    await this.options.flush();
    const page = await this.options.store.page({ query: '', before, limit: SYNC_PAGE_SIZE });
    return { entries: page.messages.map(message => syncMessage(message, this.options.owner))
      .filter((message): message is LoungeMessage => !!message && this.options.accept(message)).map(syncEntry),
      next: page.next, deletions: this.options.deletions?.page(), removals: this.options.removals?.page() };
  }
  removals(after?: string) { return this.options.removals?.page(after) ?? { entries: {} }; }
  async applyRemovals(page: HistoryRemovalPage) {
    if (Object.keys(page.entries).length && !this.options.removals) throw new Error('history-removals-unavailable');
    await this.options.removals?.apply(page.entries);
  }
  deletions(after?: string) { return this.options.deletions?.page(after) ?? { entries: {} }; }
  async applyDeletions(page: LoungeDeletionPage) { await this.options.deletions?.apply(page.entries); }

  async read(key: string) {
    await this.options.flush();
    const message = await this.options.store.get?.(key);
    const parsed = syncMessage(message, this.options.owner);
    return parsed && this.options.accept(parsed) ? parsed : null;
  }

  async missing(entries: HistoryEntry[], access: HistorySyncAccess) {
    const generations = await access.generations([...new Set(entries.map(entry => entry.conversation).filter(Boolean))]);
    const missing: string[] = [];
    for (const entry of entries) {
      if (entry.conversation && generations[entry.conversation] !== entry.generation) continue;
      const previous = await this.read(entry.key);
      const readers = new Set(previous?.delivery?.readers?.map(reader => reader.id));
      const missingReaders = entry.readers?.some(id => !readers.has(id));
      if (!previous || entry.messageStored === true && !previous.delivery?.messageStored
        || receiptRank(entry.status) > receiptRank(previous.delivery?.status)
        || entry.status === 'rejected' && previous.delivery?.status === 'pending'
        || missingReaders || entry.groupReceiptError && !previous.delivery?.groupReceiptError) missing.push(entry.key);
    }
    return missing;
  }

  async import(key: string, value: unknown, access: HistorySyncAccess) {
    const incoming = syncMessage(value, this.options.owner);
    if (!incoming || historyKey(incoming) !== key) return;
    if (incoming.conversation) {
      const generations = await access.generations([incoming.conversation]);
      if (generations[incoming.conversation] !== (incoming.generation ?? 0)) return;
    }
    await this.options.flush();
    const previous = await this.options.store.get?.(key);
    if (!this.options.current() || !this.options.accept(incoming)) return;
    const message = previous ? { ...previous, delivery: mergeDelivery(previous.delivery, incoming.delivery) } : incoming;
    if (previous && previous.delivery?.status === message.delivery?.status
      && previous.delivery?.messageStored === message.delivery?.messageStored
      && previous.delivery?.confirmed === message.delivery?.confirmed
      && previous.delivery?.groupReceiptError === message.delivery?.groupReceiptError
      && JSON.stringify(previous.delivery?.readers) === JSON.stringify(message.delivery?.readers)) return;
    await this.options.store.save(message);
    if (!this.options.accept(incoming) && incoming.conversation) {
      // Timestamp-aware stores reject stale saves atomically; legacy generation stores need explicit cleanup.
      if (!this.options.store.deleteBefore) {
        await this.options.store.deleteConversation?.(incoming.conversation, (incoming.generation ?? 0) + 1);
      }
      return;
    }
    const saved = await this.options.store.get?.(key);
    if (saved && this.options.current() && this.options.accept(saved)) this.options.restored([saved]);
  }
}
