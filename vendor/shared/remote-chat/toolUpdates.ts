export const TOOL_WATCH = 'guiToolWatch';
export const TOOL_UNWATCH = 'guiToolUnwatch';
export const TOOL_EVENT = 'guiTool/updated';

export type WatchGuiTool = <T>(body: Record<string, unknown>, receive: (value: T) => void,
  unavailable: (reason?: 'legacy') => void, disconnected?: () => void) => () => void;

const watchers = new WeakMap<object, WatchGuiTool>();
export function getGuiToolWatch(fn: object) { return watchers.get(fn); }
export function withGuiToolWatch<T extends object>(fn: T, watch?: WatchGuiTool): T {
  if (watch) watchers.set(fn, watch);
  return fn;
}

interface Subscription {
  body: Record<string, unknown>;
  receive: (value: unknown) => void;
  unavailable: (reason?: 'legacy') => void;
  disconnected?: () => void;
  id?: string;
}

// Different controllers in the same JS runtime can share one authenticated chat link.
let controllerSequence = 0;

/** Reconnects get fresh subscription IDs. The counters also work on native without Web Crypto. */
export class GuiToolUpdates {
  private readonly subscriptions = new Set<Subscription>();
  private readonly live = new Map<string, Subscription>();
  private readonly prefix = 'watch-' + (++controllerSequence) + '-';
  private connected = false;
  private serial = 0;
  supported = true;

  constructor(private readonly request: (body: Record<string, unknown>) => Promise<unknown>) {}

  watch: WatchGuiTool = (body, receive, unavailable, disconnected) => {
    const item: Subscription = { body, receive: receive as (value: unknown) => void, unavailable, disconnected };
    this.subscriptions.add(item);
    if (this.connected) this.start(item);
    return () => {
      this.subscriptions.delete(item);
      this.stop(item);
    };
  };

  setConnected(connected: boolean) {
    if (this.connected === connected) return;
    this.connected = connected;
    for (const item of this.subscriptions) {
      if (connected) this.start(item);
      else { this.stop(item); item.disconnected?.(); }
    }
  }

  receive(value: unknown) {
    if (!value || typeof value !== 'object') return;
    const params = value as Record<string, unknown>;
    if (typeof params.watchId !== 'string') return;
    const item = this.live.get(params.watchId);
    if (!item) return;
    if (params.unavailable === true) this.unsupported(item, params.legacy === true ? 'legacy' : undefined);
    else if ('data' in params) item.receive(params.data);
  }

  private start(item: Subscription) {
    if (!this.supported) { item.unavailable('legacy'); return; }
    const id = item.id = this.prefix + (++this.serial);
    this.live.set(id, item);
    void this.request({ operation: TOOL_WATCH, watchId: id, input: { ...item.body } }).then(reply => {
      if (item.id === id && (reply as { watching?: unknown } | null)?.watching !== true) this.unsupported(item);
    }).catch(() => { if (item.id === id) this.unsupported(item); });
  }

  private unsupported(item: Subscription, reason?: 'legacy') {
    this.stop(item);
    item.unavailable(reason);
  }

  private stop(item: Subscription) {
    if (!item.id) return;
    const watchId = item.id;
    this.live.delete(watchId);
    item.id = undefined;
    void this.request({ operation: TOOL_UNWATCH, watchId }).catch(() => undefined);
  }
}
