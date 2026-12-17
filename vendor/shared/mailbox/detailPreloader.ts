import { locateMail, type LocatedMailMessage, type LocatedMailSummary, type MailboxClient } from './client';
import type { MailboxCache } from './cache';

const BACKGROUND_REQUESTS = 2;
const MAX_VISIBLE_PREVIEWS = 6;
const SCROLL_SETTLE_MS = 150;
type Preview = LocatedMailMessage | undefined;
interface Entry {
  row: LocatedMailSummary;
  controller?: AbortController;
  pending?: Promise<Preview>;
}

export class MailDetailPreloader {
  private rows: LocatedMailSummary[] = [];
  private first = 0;
  private end = 0;
  private paused = false;
  private entries = new Map<string, Entry>();
  private opening?: Entry;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private client: MailboxClient, private cache: MailboxCache) {}

  setVisibleRange(startIndex: number, endExclusive: number) {
    if (this.first === startIndex && this.end === endExclusive) return;
    this.first = Math.max(0, startIndex);
    this.end = endExclusive;
    this.schedule();
  }

  setPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    this.schedule();
  }

  setRows(rows: LocatedMailSummary[]) {
    this.rows = rows;
    const selected = this.opening?.row;
    if (selected && !rows.some(row => row.key === selected.key && row.source === selected.source)) this.cancelOpen();
    this.schedule();
  }

  private schedule() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const next = new Map<string, Entry>();
    const end = Math.min(this.end, this.first + MAX_VISIBLE_PREVIEWS, this.rows.length);
    for (let i = this.first; !this.paused && i < end; i++) {
      const row = this.rows[i];
      const existing = this.entries.get(row.key);
      next.set(row.key, existing && existing.row.source === row.source ? existing : { row });
    }
    for (const entry of this.entries.values()) {
      if (next.get(entry.row.key) !== entry && this.opening !== entry) entry.controller?.abort();
    }
    this.entries = next;
    if (!next.size) return;
    // Ignore rows that merely pass through the viewport during a fling.
    this.timer = setTimeout(() => { this.timer = undefined; this.pump(); }, SCROLL_SETTLE_MS);
  }

  async open(row: LocatedMailSummary) {
    const entry = this.entries.get(row.key);
    if (this.opening !== entry) this.cancelOpen();
    if (!entry || entry.controller?.signal.aborted || (entry.controller && !entry.pending)) {
      return this.cache.detail(row.key);
    }
    // A click joins its preview or bypasses the background limit. Opening a reader may hide the entire list.
    this.opening = entry;
    try { return await this.start(entry); }
    finally {
      if (this.opening === entry) this.opening = undefined;
      this.pump();
    }
  }

  cancelOpen() {
    this.opening?.controller?.abort();
    this.opening = undefined;
  }

  private pump() {
    if (this.timer !== undefined || this.paused || this.opening) return;
    const entries = [...this.entries.values()];
    let slots = BACKGROUND_REQUESTS - entries.filter(entry => entry.pending).length;
    for (const entry of entries) {
      if (slots <= 0) return;
      if (entry.controller) continue;
      slots--;
      void this.start(entry);
    }
  }

  private start(entry: Entry) {
    if (entry.pending) return entry.pending;
    entry.controller = new AbortController();
    entry.pending = this.load(entry.row, entry.controller.signal).catch(() => undefined).finally(() => {
      entry.pending = undefined;
      this.pump();
    });
    return entry.pending;
  }

  private async load(row: LocatedMailSummary, signal: AbortSignal): Promise<Preview> {
    const stamp = this.cache.detailStamp(row);
    const cached = await this.cache.detail(row.key);
    if (signal.aborted) return;
    if (cached) return cached;
    const detail = await this.client.preview(row.accountId, row.folderId, row.id, signal);
    if (signal.aborted || detail.id !== row.id) return;
    const message = locateMail(detail, row.accountId, row.folderId);
    return this.cache.saveDetail(message, 'preview', stamp) ? message : undefined;
  }
}
