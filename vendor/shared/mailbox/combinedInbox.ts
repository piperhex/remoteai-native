import { locateMail, type LocatedMailSummary, type MailAccount, type MailboxClient } from './client';

export const INBOX_FOLDER = 'INBOX';
const PAGE_SIZE = 30;
const MAX_CONCURRENT_ACCOUNTS = 4;

function inboxSource(accountId: string) {
  return {
    accountId, rows: [] as LocatedMailSummary[], ids: new Set<string>(), position: 0,
    next: '' as string | null, cursors: new Set<string>(), total: null as number | null,
    failure: null as 'retry' | 'restart' | null,
  };
}
type Source = ReturnType<typeof inboxSource>;

function timestamp(row: LocatedMailSummary) {
  const time = Date.parse(row.date);
  return Number.isFinite(time) ? time : -Infinity;
}
function comesFirst(candidate: LocatedMailSummary, current: LocatedMailSummary) {
  const left = timestamp(candidate), right = timestamp(current);
  // An account's date-ordered stream already breaks equal-date ties by descending UID.
  return left === right ? candidate.accountId < current.accountId : left > right;
}
function leadingSource(sources: Source[]) {
  let winner: Source | undefined;
  for (const source of sources) {
    const row = source.rows[source.position];
    if (row && (!winner || comesFirst(row, winner.rows[winner.position]))) winner = source;
  }
  return winner;
}

export class CombinedInbox {
  private sources: Source[];
  private visible: LocatedMailSummary[] = [];
  private target = PAGE_SIZE;

  constructor(accounts: MailAccount[], private client: Pick<MailboxClient, 'messages'>, private query = '', loaded = 0) {
    this.sources = accounts.map(account => inboxSource(account.id));
    this.target = Math.max(PAGE_SIZE, loaded);
  }

  private async refill(source: Source) {
    const before = source.next;
    if (before === null || source.failure) return;
    try {
      const options = this.query ? { order: 'date' as const, query: this.query } : 'date';
      const page = await this.client.messages(source.accountId, INBOX_FOLDER, before, options);
      source.cursors.add(before);
      source.total = page.total ?? null;
      for (const row of page.messages) {
        if (source.ids.has(row.id)) continue;
        source.ids.add(row.id);
        source.rows.push(locateMail(row, source.accountId, INBOX_FOLDER));
      }
      source.next = page.next || null;
      if (source.next && source.cursors.has(source.next)) {
        source.failure = 'restart';
      }
    } catch (error) {
      const code = error instanceof Error ? error.message : error;
      source.failure = code === 'client.mail.changed' ? 'restart' : 'retry';
    }
  }

  private async refillSources(sources: Source[], active: () => boolean) {
    const pending = sources.values();
    const worker = async () => {
      for (const source of pending) {
        if (!active()) break;
        await this.refill(source);
      }
    };
    await Promise.all(Array.from({ length: Math.min(sources.length, MAX_CONCURRENT_ACCOUNTS) }, worker));
  }

  more() { this.target += PAGE_SIZE; }

  async retry(active: () => boolean) {
    this.visible = [];
    const retry: Source[] = [];
    this.sources = this.sources.map(source => {
      if (source.failure) {
        if (source.failure === 'restart') source = inboxSource(source.accountId);
        source.failure = null;
        retry.push(source);
      }
      source.position = 0;
      return source;
    });
    await this.refillSources(retry, active);
  }

  setUnread(row: LocatedMailSummary, unread: boolean) {
    const source = this.sources.find(item => item.accountId === row.accountId);
    const update = (item: LocatedMailSummary) => item.key === row.key ? { ...item, unread } : item;
    if (source) source.rows = source.rows.map(update);
    this.visible = this.visible.map(update);
  }

  async load(active: () => boolean, loadHistory = () => true) {
    let historyDeferred = false;
    while (active() && this.visible.length < this.target) {
      // A drained source can still contain the next global item ahead of another source's buffered head.
      const missing = this.sources.filter(s => !s.failure && s.next !== null && s.position === s.rows.length);
      if (!loadHistory() && (this.visible.length >= PAGE_SIZE || missing.some(source => source.cursors.size > 0))) {
        historyDeferred = true;
        break;
      }
      if (missing.length) {
        await this.refillSources(missing, active);
        continue;
      }
      if (!active()) break;
      const winner = leadingSource(this.sources);
      if (!winner) break;
      this.visible.push(winner.rows[winner.position++]);
    }
    const more = this.sources.some(s => s.position < s.rows.length || (!s.failure && s.next !== null));
    return {
      messages: this.visible.slice(), next: more ? 'more' : '', historyDeferred: more && historyDeferred,
      total: this.sources.every(source => !source.failure && source.total !== null)
        ? this.sources.reduce((sum, source) => sum + (source.total ?? 0), 0) : null,
      partialAccountIds: this.sources.filter(source => source.failure).map(source => source.accountId),
    };
  }
}
