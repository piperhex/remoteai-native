import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import * as Picker from 'expo-document-picker';
import * as Files from 'expo-file-system';
import { toByteArray } from 'base64-js';
import { workbookExport, workbookMime, type WorkbookFiles, type WorkbookInfo,
  type WorkbookStore } from '../../vendor/shared/workbooks/model';
import { saveExport } from '../downloads/saveExport';
import { DownloadCancelled } from '../../vendor/shared/remote-chat/fileDownload';

async function initialize() {
  const db = await openDatabaseAsync('workbooks.db');
  await db.execAsync(`CREATE TABLE IF NOT EXISTS workbooks (
    scope TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, version INTEGER NOT NULL,
    updated INTEGER NOT NULL, sheet INTEGER NOT NULL, bytes BLOB NOT NULL,
    PRIMARY KEY (scope, id))`);
  return db;
}
let connection: Promise<SQLiteDatabase> | undefined;
function database() {
  connection ??= initialize().catch(error => { connection = undefined; throw error; });
  return connection;
}

export function nativeWorkbooks(scope: string): WorkbookStore {
  return {
    async list() {
      const db = await database();
      const query = 'SELECT id, name, version, updated, sheet FROM workbooks WHERE scope=?';
      return db.getAllAsync<WorkbookInfo>(query, scope);
    },
    async read(id) {
      const db = await database();
      const row = await db.getFirstAsync<WorkbookInfo & { bytes: Uint8Array }>(
        'SELECT id, name, version, updated, sheet, bytes FROM workbooks WHERE scope=? AND id=?', scope, id);
      if (!row) return;
      const { bytes, ...info } = row;
      return { bytes, info };
    },
    async write({ id, name, version, sheet, updated }, bytes) {
      const db = await database();
      if (version === 1) {
        if (!bytes) return false;
        const result = await db.runAsync('INSERT OR IGNORE INTO workbooks VALUES (?, ?, ?, ?, ?, ?, ?)',
          scope, id, name, version, updated, sheet, bytes);
        return result.changes === 1;
      }
      const result = await db.runAsync(
        `UPDATE workbooks SET name=?, version=?, updated=?, sheet=?, bytes=COALESCE(?, bytes)
         WHERE scope=? AND id=? AND version=?`,
        name, version, updated, sheet, bytes ?? null, scope, id, version - 1);
      return result.changes === 1;
    },
    async remove({ id, version }) {
      const db = await database();
      const query = 'DELETE FROM workbooks WHERE scope=? AND id=? AND version=?';
      const result = await db.runAsync(query, scope, id, version);
      return result.changes === 1;
    },
  };
}

export function nativeWorkbookFiles(owner: string): WorkbookFiles {
  return {
    async pick() {
      const selection = await Picker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (selection.canceled) return;
      const { name, uri } = selection.assets[0];
      const info = await Files.getInfoAsync(uri);
      if (!info.exists || info.isDirectory) throw new Error('importFailed');
      return { name, size: info.size,
        read: async () => toByteArray(await Files.readAsStringAsync(uri, { encoding: Files.EncodingType.Base64 })) };
    },
    async save(name, bytes) {
      try { await saveExport(workbookExport(owner, name), bytes, workbookMime); }
      catch (error) {
        if (error instanceof DownloadCancelled) return 'cancelled';
        throw error;
      }
    },
  };
}
