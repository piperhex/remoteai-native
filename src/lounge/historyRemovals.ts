import type { SQLiteDatabase } from 'expo-sqlite';
import { historyKey } from '../../vendor/shared/lounge/archive';
import { conversationRemovalKey, messageRemovalKey, parseHistoryRemovals, removalTarget }
  from '../../vendor/shared/lounge/historyRemovals';
import type { LoungeMessage } from '../../vendor/shared/lounge/types';

export const HISTORY_REMOVAL_SCHEMA = `CREATE TABLE IF NOT EXISTS history_removals (
  scope TEXT NOT NULL, key TEXT NOT NULL, time INTEGER NOT NULL, PRIMARY KEY(scope, key));`;

export async function historyRemovalEntries(db: SQLiteDatabase, scope: string) {
  const rows = await db.getAllAsync<{ key: string; time: number }>(
    'SELECT key, time FROM history_removals WHERE scope = ?', scope);
  return Object.fromEntries(rows.map(row => [row.key, row.time]));
}

export async function historyMessageRemoved(db: SQLiteDatabase, scope: string, message: LoungeMessage) {
  const row = await db.getFirstAsync<{ key: string }>(`SELECT key FROM history_removals WHERE scope = ?
    AND (key = ? OR (key = ? AND time >= ?)) LIMIT 1`, scope, messageRemovalKey(historyKey(message)),
  conversationRemovalKey(message.conversation ?? ''), Date.parse(message.sentAt));
  return !!row;
}

/** Keep contacts and private-chat permissions when erasing just their message history. */
export async function applyHistoryRemovals(db: SQLiteDatabase, scope: string, value: Record<string, number>) {
  const entries = parseHistoryRemovals(value);
  await db.execAsync('BEGIN IMMEDIATE');
  try {
    for (const [key, time] of Object.entries(entries)) {
      const target = removalTarget(key);
      await db.runAsync(`INSERT INTO history_removals(scope, key, time) VALUES (?, ?, ?)
        ON CONFLICT(scope, key) DO UPDATE SET time = MAX(time, excluded.time)`, scope, key, time);
      if ('message' in target) await db.runAsync('DELETE FROM messages WHERE scope = ? AND key = ?', scope, target.message);
      else await db.runAsync(`DELETE FROM messages WHERE scope = ?
        AND COALESCE(json_extract(content, '$.conversation'), '') = ?
        AND time <= (SELECT time FROM history_removals WHERE scope = ? AND key = ?)`,
      scope, target.conversation, scope, key);
    }
    await db.execAsync('COMMIT');
  } catch (error) { await db.execAsync('ROLLBACK'); throw error; }
}
