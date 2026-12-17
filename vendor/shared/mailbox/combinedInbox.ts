import { locateMail, type LocatedMailSummary, type MailAccount, type MailboxClient } from './client';
import { MAIL_PAGE_SIZE, olderRows, type ListPage } from './history';
import { uidCursor } from './incremental';

export const INBOX_FOLDER = 'INBOX';
const MAX_CONCURRENT_ACCOUNTS = 4;

function inboxSource(accountId: string) {
  return {
    accountId, rows: [] as LocatedMailSummary[], ids: new Set<string>(), position: 0,
    next: '' as string | null, cursors: new Set<string>(), total: null as number | null,
    failure: null as 'retry' | 'restart' | null,
  };
}
type Source = ReturnType<typeof inboxSource>;

const times = new WeakMap<LocatedMailSummary, number>();
function timestamp(row: LocatedMailSummary) {
  let time = times.get(row);
  if (time === undefined) {
    time = Date.parse(row.date);
    if (!Number.isFinite(time)) time = -Infinity;
    times.set(row, time);
  }
  return time;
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
function groupByAccount(rows: LocatedMailSummary[]) {
  const groups = new Map<string, LocatedMailSummary[]>();
  for (const row of rows) {
    const group = groups.get(row.accountId);
    if (group) group.push(row);
    else groups.set(row.accountId, [row]);
  }
  return groups;
}

export class CombinedInbox {
  private sources: Source[];
  private visible: LocatedMailSummary[] = [];
  private target = MAIL_PAGE_SIZE;
  private seekOffset = 0;

  constructor(accounts: MailAccount[], private client: Pick<MailboxClient, 'messages'>, private query = '') {
    this.sources = accounts.map(account => inboxSource(account.id));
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

  private async refillSources(sources: Source[], active: () => boolean, progress?: () => void) {
    const pending = sources.values();
    let remaining = sources.length;
    const worker = async () => {
      for (const source of pending) {
        if (!active()) break;
        await this.refill(source);
        remaining--;
        if (remaining && active() && !source.failure) progress?.();
      }
    };
    await Promise.all(Array.from({ length: Math.min(sources.length, MAX_CONCURRENT_ACCOUNTS) }, worker));
  }

  // Reconcile each stream separately. A new item can sort below the first global page but above
  // a later jump into cached history. Showing these rows never advances the global cursor.
  mergeCached(cached: LocatedMailSummary[]) {
    const groups = groupByAccount(cached);
    const rows = this.sources.flatMap(source => {
      const previous = groups.get(source.accountId) ?? [];
      if (!source.cursors.size || source.failure) return previous;
      return source.next ? [...source.rows, ...olderRows(previous, source.rows)] : source.rows;
    });
    rows.sort((a, b) => comesFirst(a, b) ? -1 : comesFirst(b, a) ? 1 : 0);
    const oldest = cached.at(-1);
    if (!oldest) return rows.slice(0, MAIL_PAGE_SIZE);
    return rows.filter((row, i) => i < MAIL_PAGE_SIZE || !comesFirst(oldest, row));
  }

  has(row: LocatedMailSummary) {
    return this.sources.some(source => source.accountId === row.accountId && source.ids.has(row.id));
  }

  // A cached prefix can extend past one stream's last confirmed row only if that stream also
  // contributed an older, contiguous tail. Otherwise resume at the real global cursor first.
  covers(rows: LocatedMailSummary[]) {
    const oldest = rows.at(-1);
    if (!oldest || rows.length <= MAIL_PAGE_SIZE) return true;
    const tails = new Map(rows.map(row => [row.accountId, row]));
    return this.sources.every(source => {
      if (source.next === null) return true;
      const last = source.rows.at(-1);
      const tail = tails.get(source.accountId);
      return !!last && (!comesFirst(last, oldest) || (!!tail && !source.ids.has(tail.id)));
    });
  }

  more() { this.target += MAIL_PAGE_SIZE; }

  seek(prefix: LocatedMailSummary[]) {
    const groups = groupByAccount(prefix);
    this.visible = prefix;
    this.seekOffset = prefix.length;
    this.target = prefix.length + MAIL_PAGE_SIZE;
    this.sources = this.sources.map(current => {
      const { accountId } = current;
      const rows = groups.get(accountId) ?? [];
      if (current.cursors.has('') && current.next === null && !current.failure) {
        // A complete stream may use opaque IDs. It never needs an invented before cursor.
        const last = rows.at(-1);
        current.position = last ? current.rows.findIndex(row => row.id === last.id) + 1 : 0;
        if (last && !current.position) throw Error('client.mail.changed');
        return current;
      }
      const source = inboxSource(accountId);
      source.rows = rows;
      source.ids = new Set(source.rows.map(row => row.id));
      source.position = source.rows.length;
      source.next = source.rows.at(-1)?.id ?? '';
      return source;
    });
  }

  async retry(active: () => boolean) {
    if (this.seekOffset && this.sources.some(source => source.failure === 'restart')) {
      throw Error('client.mail.changed');
    }
    this.visible.length = this.seekOffset;
    const prefix = groupByAccount(this.visible);
    const retry: Source[] = [];
    this.sources = this.sources.map(source => {
      if (source.failure) {
        if (source.failure === 'restart') source = inboxSource(source.accountId);
        source.failure = null;
        retry.push(source);
      }
      source.position = prefix.get(source.accountId)?.length ?? 0;
      return source;
    });
    await this.refillSources(retry, active);
    if (this.seekOffset && retry.some(source => source.failure === 'restart')) throw Error('client.mail.changed');
  }

  setUnread(row: LocatedMailSummary, unread: boolean) {
    const source = this.sources.find(item => item.accountId === row.accountId);
    const update = (item: LocatedMailSummary) => item.key === row.key ? { ...item, unread } : item;
    if (source) source.rows = source.rows.map(update);
    this.visible = this.visible.map(update);
  }

  async load(active: () => boolean, visible: () => boolean, progress?: () => void): Promise<ListPage> {
    while (active() && this.visible.length < this.target) {
      // A drained source can still contain the next global item ahead of another source's buffered head.
      const missing = this.sources.filter(s => !s.failure && s.next !== null && s.position === s.rows.length);
      if (!visible() && missing.some(source => source.cursors.size > 0)) break;
      if (missing.length) {
        await this.refillSources(missing, active, this.visible.length ? undefined : progress);
        if (this.seekOffset && missing.some(source => source.failure === 'restart')) throw Error('client.mail.changed');
        continue;
      }
      if (!active()) break;
      const winner = leadingSource(this.sources);
      if (!winner) break;
      this.visible.push(winner.rows[winner.position++]);
    }
    const more = this.sources.some(s => s.position < s.rows.length || (!s.failure && s.next !== null));
    return {
      messages: this.visible.slice(), next: more ? 'more' : '',
      canSeek: this.sources.every(source => source.next === null || uidCursor(source.next, source.rows.at(-1))),
      total: this.sources.every(source => !source.failure && source.total !== null)
        ? this.sources.reduce((sum, source) => sum + (source.total ?? 0), 0) : null,
      partialAccountIds: this.sources.filter(source => source.failure).map(source => source.accountId),
    };
  }
}
