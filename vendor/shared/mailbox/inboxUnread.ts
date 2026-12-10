export type InboxCounts = Record<string, number | null>;

/** One instance belongs to one authenticated mailbox client. */
export class InboxUnread {
  private counts = new Map<string, number>();
  private listeners = new Set<() => void>();
  private loading = false;
  private changed = false;

  constructor(private load: () => Promise<{ counts: InboxCounts }>) {}

  snapshot = () => Array.from(this.counts.values()).reduce((sum, count) => sum + count, 0);
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  invalidate = () => {
    this.changed = true;
    void this.refresh();
  };

  refresh = async () => {
    if (this.loading || !this.listeners.size) return;
    this.loading = true;
    this.changed = false;
    try {
      const { counts } = await this.load();
      if (this.changed) return;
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
