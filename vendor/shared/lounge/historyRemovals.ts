import { historyKey, type LoungeHistoryStore } from './archive';
import type { LoungeMessage } from './types';

export const HISTORY_REMOVAL_PAGE_SIZE = 25;
export const MAX_REMOVAL_KEY_LENGTH = 420;
export interface HistoryRemovalPage { entries: Record<string, number>; next?: string }
export interface HistoryRemovalStore {
  load(): Promise<Record<string, number>>;
  apply(entries: Record<string, number>): Promise<void>;
  /** Atomically record identities of failed writes that are absent from the stored timeline. */
  clearGroup?(through: number, failedKeys: readonly string[]): Promise<void>;
  subscribe?(refresh: () => void): () => void;
}
export interface HistoryRemovalAccess {
  page(after?: string): HistoryRemovalPage;
  apply(entries: Record<string, number>): Promise<void>;
}
type RemovalTarget = { conversation: string } | { message: string };

export const conversationRemovalKey = (conversation: string) => JSON.stringify(['conversation', conversation]);
export const messageRemovalKey = (key: string) => JSON.stringify(['message', key]);

export function removalTarget(key: string): RemovalTarget {
  if (key.length > MAX_REMOVAL_KEY_LENGTH) throw new Error('invalid-history-removal');
  const parts: unknown = JSON.parse(key);
  if (!Array.isArray(parts) || parts.length !== 2 || typeof parts[1] !== 'string'
    || JSON.stringify(parts) !== key) throw new Error('invalid-history-removal');
  if (parts[0] === 'conversation' && parts[1].length <= 80) return { conversation: parts[1] };
  if (parts[0] === 'message' && parts[1].length <= 200) {
    const message: unknown = JSON.parse(parts[1]);
    if (Array.isArray(message) && message.length === 2 && message.every(value =>
      typeof value === 'string' && value.length > 0 && value.length <= 80)
      && JSON.stringify(message) === parts[1]) return { message: parts[1] };
  }
  throw new Error('invalid-history-removal');
}

export function parseHistoryRemovals(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid-history-removals');
  const entries = Object.entries(value);
  for (const [key, time] of entries) {
    removalTarget(key);
    if (!Number.isSafeInteger(time) || Number(time) <= 0) throw new Error('invalid-history-removals');
  }
  return Object.fromEntries(entries) as Record<string, number>;
}

export function parseHistoryRemovalPage(value: unknown): HistoryRemovalPage {
  if (!value || typeof value !== 'object') throw new Error('invalid-history-removal-page');
  const page = value as HistoryRemovalPage;
  const entries = parseHistoryRemovals(page.entries), keys = Object.keys(entries);
  if (keys.length > HISTORY_REMOVAL_PAGE_SIZE || page.next !== undefined
    && (typeof page.next !== 'string' || !page.next || page.next !== keys.at(-1))) {
    throw new Error('invalid-history-removal-page');
  }
  return { entries, next: page.next };
}

export function retainsHistoryMessage(entries: Record<string, number>, message: LoungeMessage) {
  return !entries[messageRemovalKey(historyKey(message))]
    && Date.parse(message.sentAt) > (entries[conversationRemovalKey(message.conversation ?? '')] ?? 0);
}

/** Durable account-local markers prevent stale peers and delayed writes from restoring erased messages. */
export class LoungeHistoryRemovals implements HistoryRemovalAccess {
  private entries: Record<string, number> = {};
  private pending: Promise<void> = Promise.resolve();
  constructor(private readonly options: {
    store?: LoungeHistoryStore; flush: () => Promise<void>; lifecycle: () => number;
    removed: (entries: Record<string, number>) => void;
  }) {}
  accepts = (message: LoungeMessage) => retainsHistoryMessage(this.entries, message);
  cutoff(conversation: string) { return this.entries[conversationRemovalKey(conversation)] ?? 0; }
  flush = () => this.pending;
  clear() { this.entries = {}; }
  async restore(current: () => boolean) {
    const entries = parseHistoryRemovals(await this.options.store?.removals?.load() ?? {});
    if (current()) this.entries = entries;
  }
  async refresh(current: () => boolean) {
    const entries = parseHistoryRemovals(await this.options.store?.removals?.load() ?? {});
    if (current()) this.merge(entries);
  }
  private merge(incoming: Record<string, number>) {
    const changed = Object.fromEntries(Object.entries(incoming)
      .filter(([key, time]) => time > (this.entries[key] ?? 0)));
    if (!Object.keys(changed).length) return;
    this.entries = { ...this.entries, ...changed };
    this.options.removed(changed);
  }
  page = (after = ''): HistoryRemovalPage => {
    const keys = Object.keys(this.entries).sort().filter(key => key > after);
    const selected = keys.slice(0, HISTORY_REMOVAL_PAGE_SIZE);
    return { entries: Object.fromEntries(selected.map(key => [key, this.entries[key]])),
      ...(keys.length > selected.length ? { next: selected.at(-1) } : {}) };
  };
  clearGroup(through: number, failedKeys: readonly string[]) {
    const entries = { [conversationRemovalKey('')]: through };
    const clear = this.options.store?.removals?.clearGroup;
    if (clear) return this.persist(entries, () => clear(through, failedKeys));
    // Older stores already support individual deletion markers.
    for (const key of failedKeys) entries[messageRemovalKey(key)] = through;
    return this.apply(entries);
  }
  apply = (value: Record<string, number>) => this.persist(value);
  private persist(value: Record<string, number>, clearGroup?: () => Promise<void>) {
    const incoming = parseHistoryRemovals(value), lifecycle = this.options.lifecycle();
    const operation = this.pending.then(async () => {
      const changed = Object.fromEntries(Object.entries(incoming)
        .filter(([key, time]) => time > (this.entries[key] ?? 0)));
      if (!Object.keys(changed).length) return;
      if (this.options.store && !this.options.store.removals) throw new Error('client.lounge.historyDeleteFailed');
      await this.options.flush();
      if (lifecycle !== this.options.lifecycle()) throw new Error('client.lounge.historyDeleteFailed');
      if (clearGroup) await clearGroup();
      else await this.options.store?.removals?.apply(changed);
      if (lifecycle !== this.options.lifecycle()) return;
      this.merge(changed);
    });
    this.pending = operation.catch(() => { /* Callers receive the failure; subsequent deletion attempts can retry. */ });
    return operation;
  }
}
