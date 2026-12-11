import { MailRefreshInterval } from './refreshInterval';

export type InboxCounts = Record<string, number | null>;
export interface InboxStatus { counts: InboxCounts; refreshSeconds?: number; versions?: Record<string, string> }

/** One instance belongs to one authenticated mailbox client. */
export class InboxUnread {
  private counts = new Map<string, number>();
  private listeners = new Set<() => void>();
  private loading = false;
  private changed = false;
  private versions?: Record<string, string>;

  readonly interval: MailRefreshInterval;
  constructor(private load: () => Promise<InboxStatus>,
    persist?: ConstructorParameters<typeof MailRefreshInterval>[0]) {
    this.interval = new MailRefreshInterval(persist);
  }

  snapshot = () => Array.from(this.counts.values()).reduce((sum, count) => sum + count, 0);
  cursor(account: string) { return /^(\d+\.\d+)\./.exec(this.versions?.[account] ?? '')?.[1]; }
  version(account: string, all: boolean) {
    const versions = this.versions;
    if (!versions) return;
    const ids = all ? Object.keys(versions).sort() : [account];
    if (!ids.length || ids.some(id => !versions[id])) return;
    return JSON.stringify(ids.map(id => [id, versions[id]]));
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  clearAccount(id: string) {
    this.counts.delete(id);
    this.invalidate();
    this.listeners.forEach(listener => listener());
  }

  invalidate = () => {
    this.changed = true;
    void this.refresh();
  };

  refresh = async () => {
    if (this.loading || !this.listeners.size) return;
    this.loading = true;
    this.changed = false;
    try {
      const revision = this.interval.revision;
      const { counts, refreshSeconds, versions } = await this.load();
      if (this.changed) return;
      this.interval.sync(refreshSeconds, revision);
      this.versions = versions;
      const next = new Map<string, number>();
      for (const [id, count] of Object.entries(counts)) {
        // A temporarily unavailable provider retains its last count. Unlinked accounts disappear.
        next.set(id, typeof count === 'number' && Number.isSafeInteger(count) && count >= 0
          ? count : this.counts.get(id) ?? 0);
      }
      this.counts = next;
      this.listeners.forEach(listener => listener());
    } catch { /* Keep the last confirmed count until the service is reachable again. */ }
    finally {
      this.loading = false;
      if (this.changed) void this.refresh();
    }
  };
}
