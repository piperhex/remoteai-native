import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import type { WorkbookInfo } from '../../vendor/shared/workbooks/model';
import { isRecent } from '../../vendor/shared/workbooks/recent';
import type { Mutation, Update, WorkbookDatabase } from '../../vendor/shared/workbooks/store';

const columns = 'id, name, version, updated, sheet, sync';
type Row = Omit<WorkbookInfo, 'sync'> & { sync: string | null };

async function initialize() {
  const db = await openDatabaseAsync('workbooks.db');
  await db.execAsync(`CREATE TABLE IF NOT EXISTS workbooks (
    scope TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, version INTEGER NOT NULL,
    updated INTEGER NOT NULL, sheet INTEGER NOT NULL, bytes BLOB NOT NULL, sync TEXT,
    PRIMARY KEY (scope, id))`);
  const schema = await db.getAllAsync<{ name: string }>('PRAGMA table_info(workbooks)');
  if (!schema.some(field => field.name === 'sync')) await db.execAsync('ALTER TABLE workbooks ADD COLUMN sync TEXT');
  return db;
}

// Serialize access to this dedicated connection. No peer or directory calls run inside a transaction.
let connection: Promise<SQLiteDatabase> | undefined;
let queue = Promise.resolve();
function access<T>(run: (db: SQLiteDatabase) => Promise<T>) {
  const result = queue.then(() => {
    connection ??= initialize().catch(error => { connection = undefined; throw error; });
    return connection.then(run);
  });
  queue = result.then(() => {}, () => {});
  return result;
}

function decode({ sync, ...info }: Row): WorkbookInfo {
  return sync ? { ...info, sync: JSON.parse(sync) } : info;
}

function values({ id, name, version, updated, sheet, sync }: WorkbookInfo) {
  return [id, name, version, updated, sheet, sync ? JSON.stringify(sync) : null];
}

async function apply(db: SQLiteDatabase, scope: string, id: string, change: Mutation) {
  const { info, fork, bytes } = change;
  if (fork) {
    const result = await db.runAsync(`INSERT INTO workbooks(scope, ${columns}, bytes)
      SELECT ?, ?, ?, ?, ?, ?, ?, bytes FROM workbooks WHERE scope=? AND id=? AND length(bytes)>0`,
    scope, ...values(fork), scope, id);
    if (!result.changes) throw new Error('missing-workbook');
  }
  if (!info) {
    await db.runAsync('DELETE FROM workbooks WHERE scope=? AND id=?', scope, id);
    return;
  }
  const reset = fork || bytes === null;
  const data = bytes ? '?' : "X''";
  const replace = bytes || reset ? ', bytes=excluded.bytes' : '';
  await db.runAsync(`INSERT INTO workbooks(scope, ${columns}, bytes)
    VALUES(?, ?, ?, ?, ?, ?, ?, ${data}) ON CONFLICT(scope, id) DO UPDATE SET
    name=excluded.name, version=excluded.version, updated=excluded.updated,
    sheet=excluded.sheet, sync=excluded.sync${replace}`, scope, ...values(info), ...(bytes ? [bytes] : []));
}

async function mutateBatch(db: SQLiteDatabase, scope: string, updates: ReadonlyMap<string, Update>) {
  await db.execAsync('BEGIN IMMEDIATE');
  try {
    for (const [id, update] of updates) {
      const row = await db.getFirstAsync<Row>(`SELECT ${columns} FROM workbooks WHERE scope=? AND id=?`, scope, id);
      const change = update(row ? decode(row) : undefined);
      if (!change) {
        await db.execAsync('ROLLBACK');
        return false;
      }
      await apply(db, scope, id, change);
    }
    await db.execAsync('COMMIT');
    return true;
  } catch (error) {
    await db.execAsync('ROLLBACK');
    throw error;
  }
}

export function nativeWorkbookDatabase(scope: string): WorkbookDatabase {
  return {
    list: () => access(async db => {
      const fields = isRecent(scope) ? columns + ', length(bytes) AS size' : columns;
      const rows = await db.getAllAsync<Row>(`SELECT ${fields} FROM workbooks WHERE scope=?`, scope);
      return rows.map(decode);
    }),
    read: id => access(async db => {
      const row = await db.getFirstAsync<Row & { bytes: Uint8Array }>(
        `SELECT ${columns}, bytes FROM workbooks WHERE scope=? AND id=?`, scope, id);
      if (!row?.bytes?.length) return;
      const { bytes, ...meta } = row;
      return { info: decode(meta), bytes };
    }),
    mutate: (id, update) => access(db => mutateBatch(db, scope, new Map([[id, update]]))),
    mutateBatch: updates => access(db => mutateBatch(db, scope, updates)),
  };
}
