import type { LocatedMailSummary } from './client';
import { sameMailbox } from './incremental';

export const MAIL_PAGE_SIZE = 30;
const VERIFY_AHEAD = 10;
const ANCHOR_MARGIN = 8;
const FRESH_TAIL_MS = 60_000;

export interface PageStart {
  offset: number;
  before: string;
  seek: boolean;
}

export interface ListPage {
  messages: LocatedMailSummary[];
  total: number | null;
  next: string;
  retainedNext?: string;
  canSeek: boolean;
  partialAccountIds: string[];
}

export function olderRows(previous: LocatedMailSummary[], confirmed: LocatedMailSummary[]) {
  const last = confirmed.at(-1);
  if (!last || !previous.length) return [];
  const index = previous.findIndex(row => row.key === last.key && sameMailbox(row, last));
  if (index < 0 || index === previous.length - 1) return [];
  const keys = new Set(confirmed.map(row => row.key));
  const latest = new Map(confirmed.map(row => [row.accountId, row]));
  return previous.slice(index + 1).filter(row => {
    const current = latest.get(row.accountId);
    return !keys.has(row.key) && (!current || sameMailbox(row, current));
  });
}

// Kept rows remain readable even while offline. Only reconcile a cached stretch when it comes into view.
// Cursor-based servers must page in order. A confirmed IMAP UID cursor also lets us jump near a visible row.
export class MailHistory {
  private stale = new Set<string>();
  private continuation = { offset: 0, before: '', seek: false };
  private canSeek = false;
  private next = '';
  private start = 0;
  private end = 0;
  private depth = 0;
  private verifiedAt = -Infinity;

  get deferred() { return this.stale.size > 0; }
  get scrolled() { return this.start > 0; }

  retain(rows: LocatedMailSummary[], depth = this.depth) {
    return this.deferred ? { depth, tail: rows.at(-1) } : undefined;
  }

  setRange(start: number, end: number) {
    this.start = Math.max(start, 0);
    this.end = Math.max(end, this.start);
  }

  private unchecked(rows: LocatedMailSummary[]) {
    if (!this.deferred || this.end === this.start) return -1;
    const to = Math.min(this.end + VERIFY_AHEAD, rows.length);
    for (let i = this.start; i < to; i++) if (this.stale.has(rows[i].key)) return i;
    return -1;
  }

  needsPage(rows: LocatedMailSummary[]) {
    return this.unchecked(rows) >= 0;
  }

  private seek(rows: LocatedMailSummary[], offset: number): PageStart {
    return { offset, before: rows[offset - 1]?.id ?? '', seek: true };
  }

  previousAnchor(rows: LocatedMailSummary[], start: PageStart) {
    if (!this.canSeek || !start.offset || !this.deferred) return;
    return this.seek(rows, Math.max(0, start.offset - ANCHOR_MARGIN));
  }

  pageStart(rows: LocatedMailSummary[]): PageStart {
    const { offset, before } = this.continuation;
    const unchecked = this.unchecked(rows);
    // 'More' at the actual footer can arrive after checking an earlier, non-contiguous stretch.
    const target = unchecked >= 0 ? unchecked : rows.length;
    if (!this.canSeek || (before && target >= offset && target < offset + MAIL_PAGE_SIZE - ANCHOR_MARGIN)) {
      return this.continuation;
    }
    const checkTail = unchecked >= 0 || this.stale.has(rows.at(-1)?.key ?? '');
    return this.seek(rows, checkTail ? Math.max(0, target - ANCHOR_MARGIN) : target);
  }

  commit(page: ListPage, previous: LocatedMailSummary[], start?: PageStart, polling = false) {
    const offset = start?.offset ?? 0;
    const { messages, total, next, partialAccountIds, canSeek } = page;
    // Legacy servers have no unread version. Poll the head at the chosen interval without
    // repeatedly checking recently read pages when the IDs, count and cursor all match.
    const age = Date.now() - this.verifiedAt;
    const fresh = polling && page.retainedNext !== undefined && !this.deferred && age >= 0 && age < FRESH_TAIL_MS;
    if (!start) {
      if (!fresh) this.verifiedAt = Date.now();
      this.canSeek = canSeek;
      this.stale.clear();
      this.depth = previous.length;
    }
    const older = next ? olderRows(previous, messages) : [];
    // A jump may leave cached rows above and below the just-verified interval.
    const pending = new Set<string>();
    for (let i = 0; i < offset; i++) {
      if (this.stale.has(messages[i].key)) pending.add(messages[i].key);
    }
    for (const row of older) {
      if (!fresh && (!start || this.stale.has(row.key))) pending.add(row.key);
    }
    this.stale = pending;
    if (!older.length) this.next = next;
    else if (!start) this.next = page.retainedNext ?? next;
    const rows = older.length ? [...messages, ...older] : messages;
    this.continuation = fresh ? { offset: rows.length, before: this.next, seek: false }
      : { offset: messages.length, before: next, seek: false };
    return { messages: rows, total, next: this.next, partialAccountIds };
  }
}
