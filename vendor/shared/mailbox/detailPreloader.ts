import { locateMail, type LocatedMailMessage, type LocatedMailSummary, type MailboxClient } from './client';
import type { MailboxCache } from './cache';

const BACKGROUND_REQUESTS = 2;
type Preview = LocatedMailMessage | undefined;
interface Entry { row: LocatedMailSummary; started: boolean; pending?: Promise<Preview> }

export class MailDetailPreloader {
  private entries = new Map<string, Entry>();
  private queued: Entry[] = [];
  private background = 0;
  private foreground = 0;

  constructor(private client: MailboxClient, private cache: MailboxCache) {}

  setRows(rows: LocatedMailSummary[]) {
    const next = new Map<string, Entry>();
    for (const row of rows) next.set(row.key, this.entries.get(row.key) ?? { row, started: false });
    this.entries = next;
    this.queued = [...next.values()].filter(entry => !entry.started).reverse();
    this.pump();
  }

  async open(row: LocatedMailSummary) {
    const entry = this.entries.get(row.key);
    if (!entry) return this.cache.detail(row.key);
    // Join the selected preview or start it immediately, even with both background slots occupied.
    this.foreground++;
    try { return await this.start(entry); }
    finally { this.foreground--; this.pump(); }
  }

  private pump() {
    while (!this.foreground && this.background < BACKGROUND_REQUESTS && this.queued.length) {
      const entry = this.queued.pop()!;
      if (entry.started) continue;
      this.background++;
      void this.start(entry).finally(() => { this.background--; this.pump(); });
    }
  }

  private start(entry: Entry) {
    if (entry.pending) return entry.pending;
    entry.started = true;
    entry.pending = this.load(entry).catch(() => undefined).finally(() => { entry.pending = undefined; });
    return entry.pending;
  }

  private async load(entry: Entry): Promise<Preview> {
    const { row } = entry;
    const cached = await this.cache.detail(row.key);
    if (this.entries.get(row.key) !== entry) return;
    if (cached) return cached;
    const detail = await this.client.preview(row.accountId, row.folderId, row.id);
    if (this.entries.get(row.key) !== entry || detail.id !== row.id) return;
    const message = locateMail(detail, row.accountId, row.folderId);
    this.cache.saveDetail(message, 'preview');
    return message;
  }
}
