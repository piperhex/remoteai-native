import { isPackage, maxWorkbookBytes, type WorkbookInfo } from './model';
import type { Update, WorkbookDatabase } from './store';

export interface WorkbookPreview {
  name: string;
  path: string;
  source: string;
  bytes: Uint8Array;
}

// The workbook library only accepts UUIDs. These local keys can never be directory entries.
export const recentFolder = 'recent:workbooks';
export const isRecent = (id: string) => id.startsWith('recent:');
export const recentScope = (scope: string) => 'recent:' + scope;
const maxEntries = 20;
const maxCacheBytes = 3 * maxWorkbookBytes;

export function remoteWorkbookSource(path: string, threadId: string | null, deviceId?: string) {
  // Relative references are resolved against the conversation's working directory.
  const absolute = /^(?:[a-z]:[\\/]|\/|\\\\)/i.test(path);
  return JSON.stringify(['remote', deviceId, deviceId && absolute ? undefined : threadId]);
}

function recentId({ path, source }: WorkbookPreview) {
  const windows = /^(?:[a-z]:[\\/]|\\\\)/i.test(path);
  const normalized = windows ? path.replaceAll('\\', '/').toLowerCase() : path;
  return 'recent:' + JSON.stringify([source, normalized]);
}

function newest(rows: WorkbookInfo[]) {
  return rows.sort((a, b) => b.updated - a.updated);
}

function nextTime(rows: WorkbookInfo[]) {
  return Math.max(Date.now(), (rows[0]?.updated ?? 0) + 1);
}

/** This database is scoped separately from editable workbooks and has no sync or file-system operations. */
export class RecentWorkbooks {
  private queue = Promise.resolve();
  rows: WorkbookInfo[] = [];

  constructor(private db: WorkbookDatabase, private changed: (failed: boolean) => void) {}

  private run(operation?: (rows: WorkbookInfo[]) => Promise<boolean>) {
    this.queue = this.queue.then(async () => {
      const rows = newest(await this.db.list());
      const ok = !operation || await operation(rows);
      this.rows = operation ? newest(await this.db.list()) : rows;
      this.changed(!ok);
    }).catch(() => this.changed(true));
    return this.queue;
  }

  refresh() { return this.run(); }

  remember(file: WorkbookPreview, sheet: number) {
    const { bytes, name } = file;
    if (!isPackage(bytes) || bytes.length > maxWorkbookBytes) return Promise.resolve();
    const id = recentId(file);
    return this.run(rows => {
      const updated = nextTime(rows);
      const changes = new Map<string, Update>();
      changes.set(id, before => ({
        info: { id, name: name.replace(/\.xlsx$/i, ''), sheet, updated, size: bytes.length,
          version: (before?.version ?? 0) + 1 },
        bytes,
      }));
      let total = bytes.length;
      let count = 1;
      for (const row of rows) {
        if (row.id === id) continue;
        total += row.size ?? maxWorkbookBytes;
        if (++count > maxEntries || total > maxCacheBytes) {
          changes.set(row.id, before => before && before.updated > row.updated ? { info: before } : {});
        }
      }
      return this.db.mutateBatch(changes);
    });
  }

  async read(id: string) {
    await this.queue;
    return this.db.read(id);
  }

  /** Only update metadata. A late acknowledgement must not recreate a cleared or replaced file. */
  reopened({ id, updated, version }: WorkbookInfo) {
    return this.run(rows => this.db.mutate(id, before => {
      if (!before || before.version !== version || before.updated !== updated) return { info: before };
      return { info: { ...before, updated: nextTime(rows) } };
    }));
  }

  remove(id?: string) {
    return this.run(rows => {
      const changes = new Map<string, Update>();
      for (const row of rows) {
        if (!id || id === row.id) changes.set(row.id, () => ({}));
      }
      return changes.size ? this.db.mutateBatch(changes) : Promise.resolve(true);
    });
  }
}
