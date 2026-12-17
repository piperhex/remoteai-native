import type { SQLiteDatabase } from 'expo-sqlite';
import type { MailRecordEdit, MailRecordMode } from '../../vendor/shared/mailbox/cacheRecords';
import type { AuthSession } from '../types';

const databaseName = 'mailbox-v1.db';
const schema = `
PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS inbox(scope TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS preview_index(scope TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS details(
  scope TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(scope, key)
);`;
let database: Promise<SQLiteDatabase> | undefined;
let pending: Promise<unknown> = Promise.resolve();

export function mailboxOwner(session: AuthSession) {
  const userId = session.profile?.id;
  return JSON.stringify([session.baseUrl.trim().replace(/\/+$/, ''), userId ? 'id' : 'email',
    userId || session.email.trim().toLowerCase()]);
}

async function openDatabase() {
  const [{ openDatabaseAsync }, { cacheDirectory }] = await Promise.all([
    import('expo-sqlite'), import('expo-file-system'),
  ]);
  if (!cacheDirectory) throw new Error('mail-cache-directory');
  const db = await openDatabaseAsync(databaseName, {}, cacheDirectory);
  try {
    await db.execAsync(schema);
    return db;
  } catch (error) { await db.closeAsync(); throw error; }
}

function queue<T>(operation: () => Promise<T>) {
  const result = pending.then(operation);
  pending = result.catch(() => undefined);
  return result;
}
function connection() {
  database ??= openDatabase().catch(error => { database = undefined; throw error; });
  return database;
}
async function lookup(db: SQLiteDatabase, scope: string) {
  const row = await db.getFirstAsync<{ data: string }>('SELECT data FROM inbox WHERE scope = ?', scope);
  return row?.data ?? null;
}
function deleteBodies(db: SQLiteDatabase, scope: string, prefix: string) {
  return db.runAsync('DELETE FROM details WHERE scope=? AND substr(key,1,length(?))=?', scope, prefix, prefix);
}

export function createNativeMailCache(session: AuthSession, current: () => boolean) {
  const scope = mailboxOwner(session);
  const read = (get: (db: SQLiteDatabase) => Promise<string | null>) => queue(async () => {
    if (!current()) return null;
    const value = await get(await connection());
    return current() ? value : null;
  });
  const write = (run: (db: SQLiteDatabase) => Promise<unknown>) => queue(async () => {
    if (!current()) return;
    const db = await connection();
    if (current()) await run(db);
  });
  const update = (change: (saved: string | null) => string) => write(db =>
    db.withTransactionAsync(async () => {
      const previous = await lookup(db, scope);
      if (!current()) return;
      const value = change(previous);
      if (value === previous) return;
      await db.runAsync('INSERT OR REPLACE INTO inbox(scope, data) VALUES (?, ?)', scope, value);
      await db.runAsync('DELETE FROM preview_index WHERE scope=?', scope);
    }));
  const records = (mode: MailRecordMode, change: MailRecordEdit) => write(db =>
    db.withTransactionAsync(async () => {
      const row = await db.getFirstAsync<{ data: string }>('SELECT data FROM preview_index WHERE scope=?', scope);
      const list = mode === 'preview' && row ? null : await lookup(db, scope);
      if (!current()) return;
      const next = change({ index: row?.data ?? null, list });
      if (!next) return;
      if (next.list) await db.runAsync('INSERT OR REPLACE INTO inbox(scope, data) VALUES (?, ?)', scope, next.list);
      await db.runAsync('INSERT OR REPLACE INTO preview_index(scope, data) VALUES (?, ?)', scope, next.index);
      const saveBody = next.list
        ? 'INSERT OR REPLACE INTO details(scope, key, data) VALUES (?, ?, ?)'
        : 'INSERT OR IGNORE INTO details(scope, key, data) VALUES (?, ?, ?)';
      for (const [key, value] of next.bodies) await db.runAsync(saveBody, scope, key, value);
      for (const prefix of next.clearedPrefixes ?? []) await deleteBodies(db, scope, prefix);
      for (const key of next.removed ?? []) {
        await db.runAsync('DELETE FROM details WHERE scope=? AND key=?', scope, key);
      }
    }));
  return {
    read: () => read(db => lookup(db, scope)),
    write: (value: string) => update(() => value),
    update,
    records,
    readDetail: (key: string) => read(async db => {
      const row = await db.getFirstAsync<{ data: string }>('SELECT data FROM details WHERE scope=? AND key=?', scope, key);
      return row?.data ?? null;
    }),
    writeDetail: (key: string, value: string) => write(db =>
      db.runAsync('INSERT OR REPLACE INTO details(scope, key, data) VALUES (?, ?, ?)', scope, key, value)),
    clearDetails: (prefix: string) => write(db => deleteBodies(db, scope, prefix)),
  };
}

export function clearNativeMailCache(session: AuthSession) {
  const scope = mailboxOwner(session);
  // Queue removal before publishing the new session so delayed work from the old login cannot restore its mail.
  return queue(async () => {
    if (!database) {
      const { cacheDirectory, getInfoAsync } = await import('expo-file-system');
      if (!cacheDirectory || !(await getInfoAsync(cacheDirectory + databaseName)).exists) return;
    }
    const db = await connection();
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM inbox WHERE scope=?', scope);
      await db.runAsync('DELETE FROM preview_index WHERE scope=?', scope);
      await db.runAsync('DELETE FROM details WHERE scope=?', scope);
    });
  });
}
