import { expect, it, vi } from 'vitest';
import { checkFile, maxWorkbookBytes, workbookMime } from '../../vendor/shared/workbooks/model';
import { nativeWorkbookFiles, nativeWorkbooks } from './storage';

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

it('keeps native metadata, bytes and compare-and-swap versions in one SQLite row per owner', async () => {
  const store = nativeWorkbooks('fixture'), other = nativeWorkbooks('other');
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
