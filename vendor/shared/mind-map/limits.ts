import { DEFAULT_MAP_LIMITS, parseMapLimits } from '../chat/mindMapLimits';
import type { MapSync } from './model';

interface LimitStorage {
  read(key: string): string | null;
  write(key: string, value: string): void;
  loadLimits?: MapSync['loadLimits'];
}

const deadlineMs = 5000;

/** Isolated from the workbook so a bad cache or failed write cannot invalidate local edits. */
export class MapLimitCache {
  current = DEFAULT_MAP_LIMITS;
  pending?: Promise<void>;
  private request?: AbortController;

  constructor(private key: string, private storage: LimitStorage) {
    if (!storage.loadLimits) return;
    try {
      const cached = storage.read(key);
      if (cached) this.current = parseMapLimits(JSON.parse(cached)) ?? DEFAULT_MAP_LIMITS;
    } catch { /* Storage can be unavailable during an offline session. */ }
  }

  cancel() {
    this.request?.abort();
    this.request = undefined;
    this.pending = undefined;
  }

  refresh() {
    const load = this.storage.loadLimits;
    if (!load || this.pending) return this.pending;
    const abort = new AbortController();
    this.request = abort;
    const timeout = setTimeout(() => abort.abort(), deadlineMs);
    const cancelled = new Promise<undefined>(resolve => {
      abort.signal.addEventListener('abort', () => resolve(undefined), { once: true });
    });
    const response = Promise.resolve().then(() => abort.signal.aborted ? undefined : load(abort.signal));
    this.pending = Promise.race([response, cancelled])
      .then(value => {
        if (abort.signal.aborted) return;
        const limits = parseMapLimits(value);
        if (!limits) return;
        this.current = limits;
        this.storage.write(this.key, JSON.stringify(limits));
      })
      .catch(() => { /* Offline devices and older servers keep the last valid policy. */ })
      .finally(() => {
        clearTimeout(timeout);
        if (this.request === abort) {
          this.request = undefined;
          this.pending = undefined;
        }
      });
    return this.pending;
  }
}
