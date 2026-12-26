import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import type { PresentationInfo, PresentationStore } from '../../vendor/shared/presentation/store';

const fields = 'id, name, version, updated, COALESCE(length(bytes), 0) AS size';
let connection: Promise<SQLiteDatabase> | undefined;

async function initialize() {
  const db = await openDatabaseAsync('presentations.db');
  await db.execAsync(`CREATE TABLE IF NOT EXISTS presentations (
    scope TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, version INTEGER NOT NULL,
    updated INTEGER NOT NULL, bytes BLOB, PRIMARY KEY (scope, id))`);
  return db;
}

function database() {
  return connection ??= initialize().catch(error => { connection = undefined; throw error; });
}

async function write(scope: string, info: PresentationInfo, bytes?: Uint8Array | null) {
  const db = await database();
  const { id, name, updated, version, size } = info;
  if (bytes !== undefined && (bytes?.length ?? 0) !== size) return false;
  if (version === 1) {
    if (bytes === undefined) return false;
    const result = await db.runAsync(`INSERT INTO presentations(scope, id, name, updated, version, bytes)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(scope, id) DO NOTHING`, scope, id, name, updated, version, bytes);
    return result.changes === 1;
  }
  // Renaming a file must never read, rewrite or clear its previous contents.
  const result = bytes === undefined
    ? await db.runAsync(`UPDATE presentations SET name=?, updated=?, version=?
      WHERE scope=? AND id=? AND version=?`, name, updated, version, scope, id, version - 1)
    : await db.runAsync(`UPDATE presentations SET name=?, updated=?, version=?, bytes=?
      WHERE scope=? AND id=? AND version=?`, name, updated, version, bytes, scope, id, version - 1);
  return result.changes === 1;
}

async function removeBatch(scope: string, rows: readonly PresentationInfo[]) {
  if (!rows.length) return true;
  const db = await database();
  const changed = new Error('presentation-changed');
  try {
    await db.withExclusiveTransactionAsync(async transaction => {
      for (const { id, version } of rows) {
        const result = await transaction.runAsync(
          'DELETE FROM presentations WHERE scope=? AND id=? AND version=?', scope, id, version);
        if (result.changes !== 1) throw changed;
      }
    });
    return true;
  } catch (error) {
    if (error === changed) return false;
    throw error;
  }
}

export function nativePresentationStore(scope: string): PresentationStore {
  return {
    async list() {
      const db = await database();
      return db.getAllAsync<PresentationInfo>(`SELECT ${fields} FROM presentations WHERE scope=?`, scope);
    },
    async read(id) {
      const db = await database();
      const row = await db.getFirstAsync<PresentationInfo & { bytes: Uint8Array | null }>(
        `SELECT ${fields}, bytes FROM presentations WHERE scope=? AND id=?`, scope, id);
      if (!row) return;
      const { bytes, ...info } = row;
      return { info, bytes };
    },
    write: (info, bytes) => write(scope, info, bytes),
    removeBatch: rows => removeBatch(scope, rows),
  };
}
