import { outdated, type WorkbookData, type WorkbookInfo, type WorkbookStore } from './model';

export interface Mutation {
  /** Omit info to remove the original row. A fork moves its package to the new id atomically. */
  info?: WorkbookInfo;
  fork?: WorkbookInfo;
  /** No bytes means a metadata-only change. Null explicitly drops the package. */
  bytes?: Uint8Array | null;
}

export type Update = (before?: WorkbookInfo) => Mutation | undefined;
export interface WorkbookDatabase {
  list(): Promise<WorkbookInfo[]>;
  read(id: string): Promise<WorkbookData | undefined>;
  /** Read the latest metadata, decide, and apply the result in a single storage transaction. */
  mutate(id: string, update: Update): Promise<boolean>;
  /** A failed precondition cancels every change in the transaction. */
  mutateBatch(updates: ReadonlyMap<string, Update>): Promise<boolean>;
}

export function localStore(db: WorkbookDatabase, newSalt?: () => string): WorkbookStore {
  const removal = (info: WorkbookInfo): Update => before => {
    if (!before || before.version !== info.version || before.sync?.pending === 'delete') return;
    const { remote, outgoing, local } = before.sync ?? {};
    if (!newSalt || (!remote && !outgoing)) return {};
    // A remote rename can invalidate an offline delete. Hide the package from readers and
    // peers immediately but retain the last published bytes until the directory confirms.
    const cached = local?.key && (local.key === remote?.versionKey || local.key === outgoing?.versionKey)
      ? local : undefined;
    return { info: { ...before, name: '', version: before.version + 1,
      sync: { remote, outgoing, local: cached, pending: 'delete' } }, bytes: cached ? undefined : null };
  };
  return {
    list: async () => (await db.list()).filter(item => item.sync?.pending !== 'delete'),
    async read(id) {
      const data = await db.read(id);
      if (data?.info.sync?.pending !== 'delete') return data;
    },
    write(info, bytes) {
      return db.mutate(info.id, before => {
        if ((before?.version ?? 0) !== info.version - 1 || (!before && !bytes)) return;
        if (before?.sync?.pending === 'delete' || (bytes && before && outdated(before))) return;
        if (newSalt) {
          const previous = before?.sync;
          const local = bytes || !previous ? { salt: newSalt() } : previous.local;
          const pending = bytes || !previous?.remote || previous.pending === 'save' ? 'save' : 'rename';
          info.sync = { ...previous, local, pending };
        }
        return { info, bytes };
      });
    },
    remove: info => db.mutate(info.id, removal(info)),
    removeBatch: rows => db.mutateBatch(new Map(rows.map(info => [info.id, removal(info)]))),
  };
}
