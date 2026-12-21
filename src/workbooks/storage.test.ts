import { expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { checkFile, maxWorkbookBytes, workbookMime } from '../../vendor/shared/workbooks/model';
import { reconcileWorkbook } from '../../vendor/shared/workbooks/reconcile';
import { localStore } from '../../vendor/shared/workbooks/store';
import { RecentWorkbooks, recentScope } from '../../vendor/shared/workbooks/recent';
import { nativeWorkbookFiles } from './storage';
import { nativeWorkbookDatabase } from './database';

const files = vi.hoisted(() => ({
  pick: vi.fn(), info: vi.fn(), read: vi.fn(), save: vi.fn(),
}));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: files.pick }));
vi.mock('expo-file-system', () => ({
  getInfoAsync: files.info, readAsStringAsync: files.read, EncodingType: { Base64: 'base64' },
}));
vi.mock('../downloads/saveExport', () => ({ saveExport: files.save }));
vi.mock('expo-sqlite', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  return { openDatabaseAsync: async () => {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE workbooks (
      scope TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, version INTEGER NOT NULL,
      updated INTEGER NOT NULL, sheet INTEGER NOT NULL, bytes BLOB NOT NULL,
      PRIMARY KEY (scope, id));
      INSERT INTO workbooks VALUES ('legacy', 'original', 'Budget', 7, 9, 2, X'504b03040080ff')`);
    type Param = number | string | null | Uint8Array;
    return {
      execAsync: (sql: string) => db.exec(sql),
      runAsync: (sql: string, ...args: Param[]) => db.prepare(sql).run(...args),
      getFirstAsync: (sql: string, ...args: Param[]) => db.prepare(sql).get(...args),
      getAllAsync: (sql: string, ...args: Param[]) => db.prepare(sql).all(...args),
    };
  } };
});

const original = new Uint8Array([80, 75, 3, 4, 0, 128, 255]);
const changed = new Uint8Array([80, 75, 3, 4, 1, 0, 2]);

it('keeps preview history on the device per account, separate from editable workbooks', async () => {
  const db = nativeWorkbookDatabase(recentScope('preview-a'));
  const other = nativeWorkbookDatabase(recentScope('preview-b'));
  const library = nativeWorkbookDatabase('preview-a');
  const recents = new RecentWorkbooks(db, vi.fn());
  const file = { name: '账单.xlsx', path: 'C:/账单.xlsx', bytes: original, source: 'host' };
  await recents.remember(file, 1);
  await recents.remember({ ...file, bytes: changed }, 0);
  expect(recents.rows).toHaveLength(1);
  const [row] = recents.rows;
  expect(row).toMatchObject({ size: changed.length, version: 2, sheet: 0 });
  expect((await recents.read(row.id))?.bytes).toEqual(changed);
  expect(await other.list()).toEqual([]);
  expect(await library.list()).toEqual([]);
  await library.mutate('a', () => ({ info: { ...row, id: 'a' }, bytes: original }));
  await recents.remove();
  expect(await db.read(row.id)).toBeUndefined();
  expect((await library.read('a'))?.bytes).toEqual(original);
});

it('migrates the old schema in place and atomically moves a conflicting blob to a new row', async () => {
  const db = nativeWorkbookDatabase('legacy');
  const before = { id: 'original', name: 'Budget', version: 7, updated: 9, sheet: 2 };
  expect(await db.read(before.id)).toEqual({ info: before, bytes: original });
  const remote = { id: before.id, title: 'Updated', revision: 1, versionKey: 'f'.repeat(64), modified: 11,
    deleted: false };
  const collision = () => before.id;
  await expect(db.mutate(before.id, row => reconcileWorkbook(row, remote, collision))).rejects.toThrow();
  expect(await db.read(before.id)).toEqual({ info: before, bytes: original });
  expect(await db.mutate(before.id, row => reconcileWorkbook(row, remote, randomUUID))).toBe(true);
  const rows = await db.list();
  const fork = rows.find(row => row.id !== before.id)!;
  expect(fork.sync?.pending).toBe('save');
  expect((await db.read(fork.id))?.bytes).toEqual(original);
  expect(rows.find(row => row.id === before.id)?.sync?.remote).toEqual(remote);
  expect(await db.read(before.id)).toBeUndefined();
});

it('persists remote-only entries and an offline deletion without serving deleted bytes', async () => {
  const db = nativeWorkbookDatabase('signed');
  const store = localStore(db, randomUUID);
  const remote = { id: randomUUID(), title: 'Shared', revision: 8, versionKey: 'a'.repeat(64), modified: 123,
    deleted: false };
  await db.mutate(remote.id, row => reconcileWorkbook(row, remote, randomUUID));
  expect(await store.read(remote.id)).toBeUndefined();
  const [row] = await store.list();
  expect(row.sync?.remote).toEqual(remote);
  const local = { key: remote.versionKey, salt: randomUUID() };
  await db.mutate(row.id, () => ({ info: { ...row, version: 2, sync: { remote, local } }, bytes: original }));
  const [cached] = await store.list();
  expect(await store.remove(row)).toBe(false);
  expect(await store.remove(cached)).toBe(true);
  expect(await store.list()).toEqual([]);
  expect(await store.read(row.id)).toBeUndefined();
  expect((await db.list())[0].sync).toEqual({ remote, local, pending: 'delete' });
  const renamed = { ...remote, revision: 9, title: 'Updated' };
  await db.mutate(row.id, current => reconcileWorkbook(current, renamed, randomUUID));
  const restored = await store.read(row.id);
  expect(restored?.info.name).toBe('Updated');
  expect(restored?.bytes).toEqual(original);
  expect(await store.remove(restored!.info)).toBe(true);
  const deleted = { ...remote, revision: 10, deleted: true, title: '', versionKey: '' };
  await db.mutate(row.id, current => reconcileWorkbook(current, deleted, randomUUID));
  expect(await db.list()).toEqual([]);
  expect(await db.read(row.id)).toBeUndefined();
});

it('keeps native metadata, bytes and compare-and-swap versions in one SQLite row per owner', async () => {
  const store = localStore(nativeWorkbookDatabase('fixture'));
  const other = localStore(nativeWorkbookDatabase('other'));
  const info = { id: 'a', name: '预算', updated: 20, version: 1, sheet: 0 };
  expect(await store.write(info, original)).toBe(true);
  expect(await store.write(info, changed)).toBe(false);
  expect(await other.list()).toEqual([]);
  expect(await other.read(info.id)).toBeUndefined();
  const rename = { ...info, name: '出差', version: 2 };
  expect(await store.write(rename)).toBe(true);
  expect(await store.list()).toEqual([rename]);
  expect(await store.read(info.id)).toEqual({ info: rename, bytes: original });
  const edit = { ...rename, version: 3, sheet: 1 };
  expect(await store.write(edit, changed)).toBe(true);
  expect(await store.write(edit, original)).toBe(false);
  expect(await store.remove(rename)).toBe(false);
  expect(await store.read(info.id)).toEqual({ info: edit, bytes: changed });
  expect(await store.remove(edit)).toBe(true);
  expect(await store.list()).toEqual([]);
});

it('checks cached file size before decoding, then publishes an independent managed .xlsx copy', async () => {
  const io = nativeWorkbookFiles('fixture');
  const name = '预算.xlsx';
  files.pick.mockResolvedValue({ canceled: false, assets: [{ name, uri: 'file:///cache/input' }] });
  files.info.mockResolvedValueOnce({ exists: true, size: maxWorkbookBytes + 1 });
  expect(checkFile((await io.pick())!)).toBe('tooLarge');
  expect(files.read).not.toHaveBeenCalled();
  files.info.mockResolvedValueOnce({ exists: true, size: original.length });
  files.read.mockResolvedValueOnce(Buffer.from(original).toString('base64'));
  const file = (await io.pick())!;
  expect(await file.read()).toEqual(original);
  await io.save(name, changed);
  expect(files.save).toHaveBeenCalledWith(expect.objectContaining({
    owner: 'fixture', scope: 'computer', deviceId: 'workbooks', path: name,
  }), changed, workbookMime);
  files.pick.mockResolvedValueOnce({ canceled: true });
  expect(await io.pick()).toBeUndefined();
});

it('rolls back the whole folder when a later worksheet changed after confirmation', async () => {
  const store = localStore(nativeWorkbookDatabase('folders'));
  const one = { id: 'one', name: 'Plan', updated: 20, version: 1, sheet: 0 };
  const two = { ...one, id: 'two', name: 'Review' };
  const newer = { ...two, version: 2 };
  expect(await store.write(one, original)).toBe(true);
  expect(await store.write(two, original)).toBe(true);
  expect(await store.write(newer, changed)).toBe(true);
  expect(await store.removeBatch([one, two])).toBe(false);
  expect(await store.read(one.id)).toEqual({ info: one, bytes: original });
  expect(await store.read(two.id)).toEqual({ info: newer, bytes: changed });
  expect(await store.removeBatch([one, newer])).toBe(true);
  expect(await store.list()).toEqual([]);
});
