import type Storage from 'expo-sqlite/kv-store';
import type { ReplicaRecord, ReplicaStore } from '../../vendor/shared/replicas/model';

type Store = Pick<typeof Storage, 'getAllKeys' | 'getItem' | 'multiSet'>;

// A transient failure preparing a SQLite statement can be retried safely for reads only.
async function readWithRetry<T>(read: () => Promise<T>) {
  try { return await read(); }
  catch { return read(); }
}

export function nativeReplicaStore<Body>(storage: Store, kind: 'boards' | 'notes', scope: string): ReplicaStore<Body> {
  const prefix = 'remoteai.' + kind + '.v1:' + scope + ':';
  const read = async (key: string) => {
    const value = await readWithRetry(() => storage.getItem(key));
    return value ? JSON.parse(value) as ReplicaRecord<Body> : undefined;
  };
  return {
    async list() {
      // Expo multiGet starts one native statement per key. On Android a large parallel batch can lose
      // a statement during preparation. Read one row at a time and release its JSON before the next read.
      const keys = await readWithRetry(() => storage.getAllKeys());
      const records: ReplicaRecord<Body>[] = [];
      for (const key of keys) {
        if (!key.startsWith(prefix)) continue;
        const row = await read(key);
        if (row) records.push(row);
      }
      return records;
    },
    read: id => read(prefix + id),
    write: rows => storage.multiSet(rows.map(row => [prefix + row.id, JSON.stringify(row)])),
  };
}
