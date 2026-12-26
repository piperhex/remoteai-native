import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { folderPreferences } from '../../vendor/shared/library/preferences';
import { PresentationLibrary } from '../../vendor/shared/presentation/library';
import { nativePresentationStore } from './presentationStore';

vi.mock('expo-sqlite', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  return { openDatabaseAsync: async () => {
    const db = new DatabaseSync(':memory:');
    type Argument = string | number | Uint8Array | null;
    const runAsync = (sql: string, ...values: Argument[]) => db.prepare(sql).run(...values);
    return {
      execAsync: (sql: string) => db.exec(sql),
      runAsync,
      getFirstAsync: (sql: string, ...values: Argument[]) => db.prepare(sql).get(...values),
      getAllAsync: (sql: string, ...values: Argument[]) => db.prepare(sql).all(...values),
      withExclusiveTransactionAsync: async (run: (db: { runAsync: typeof runAsync }) => Promise<void>) => {
        db.exec('BEGIN');
        try { await run({ runAsync }); db.exec('COMMIT'); }
        catch (error) { db.exec('ROLLBACK'); throw error; }
      },
    };
  } };
});

const blank = { id: 'a', name: '计划.pptx', version: 1, updated: 1, size: 0 };
const bytes = new Uint8Array([80, 75, 3, 4, 0, 128, 255]);
const deck = { ...blank, id: 'b', name: '月报.pptx', size: bytes.length };

it('keeps empty slides reopenable, isolates accounts and persists only the latest saved revision', async () => {
  const store = nativePresentationStore('first');
  const other = nativePresentationStore('second');
  expect(await store.write(blank, null)).toBe(true);
  expect(await store.read(blank.id)).toEqual({ info: blank, bytes: null });
  expect(await store.write(blank, null)).toBe(false);
  expect(await other.list()).toEqual([]);
  expect(await other.read(blank.id)).toBeUndefined();
  expect(await other.write(blank, null)).toBe(true);
  const saved = { ...blank, version: 2, updated: 2, size: bytes.length };
  expect(await store.write(saved, bytes)).toBe(true);
  expect(await store.write(saved, bytes)).toBe(false);
  const renamed = { ...saved, name: '总结.pptx', version: 3 };
  expect(await store.write(renamed)).toBe(true);
  expect(await store.list()).toEqual([renamed]);
  expect(await nativePresentationStore('first').read(blank.id)).toEqual({ info: renamed, bytes });
  expect(await other.read(blank.id)).toEqual({ info: blank, bytes: null });
});

it('rolls back all deletions on a stale confirmation and does not resurrect a deleted presentation', async () => {
  const store = nativePresentationStore('folder');
  expect(await store.write(blank, null)).toBe(true);
  expect(await store.write(deck, bytes)).toBe(true);
  const renamed = { ...deck, name: '复盘.pptx', version: 2 };
  expect(await store.write(renamed)).toBe(true);
  expect(await store.removeBatch([blank, deck])).toBe(false);
  expect(await store.read(blank.id)).toEqual({ info: blank, bytes: null });
  expect(await store.read(deck.id)).toEqual({ info: renamed, bytes });
  expect(await store.removeBatch([blank, renamed])).toBe(true);
  expect(await store.removeBatch([])).toBe(true);
  expect(await store.write({ ...renamed, version: 3 }, bytes)).toBe(false);
  expect(await store.list()).toEqual([]);
});

it('reopens the converted PPTX in its saved folder without replacing the active editor session', async () => {
  const scope = 'saved-folder';
  const preferences = folderPreferences('presentations');
  const open = () => new PresentationLibrary({
    scope, preferences, randomId: randomUUID, store: nativePresentationStore(scope),
  });
  const first = open();
  await first.refresh();
  const folder = first.folders.create('计划');
  expect(folder).toBeTruthy();
  const original = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  expect(await first.importFile('原稿.ppt', original, folder)).toBe(true);
  const id = first.current!.info.id;
  expect(await first.save(bytes, '终稿.pptx')).toBe(true);
  expect(first.current?.bytes).toBe(original);
  const reopened = open();
  await reopened.refresh();
  expect(reopened.rows).toMatchObject([{ id, name: '终稿.pptx', version: 2 }]);
  expect(reopened.folders.index.parents.get(id)).toBe(folder);
  expect(await reopened.open(id)).toBe(true);
  expect(reopened.current?.bytes).toEqual(bytes);
  expect(await reopened.rename(reopened.rows[0], '更新')).toBe(true);
  expect(await first.save(bytes)).toBe(false);
  expect(first.issue).toBe('changed');
  expect((await first.read(id))?.info.name).toBe('更新.pptx');
});
