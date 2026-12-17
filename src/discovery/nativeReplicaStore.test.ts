import { expect, it, vi } from 'vitest';
import { nativeReplicaStore } from './nativeReplicaStore';

const prefix = 'remoteai.notes.v1:alice:';

function fixture() {
  const storage = {
    getAllKeys: vi.fn(async () => [prefix + 'one']),
    getItem: vi.fn(async (key: string): Promise<string | null> => JSON.stringify({ id: key.slice(prefix.length) })),
    multiSet: vi.fn(async (_rows: [string, string][]) => {}),
  };
  return { storage, store: nativeReplicaStore(storage, 'notes', 'alice') };
}

it('loads a long note list one row at a time and keeps other accounts and boards separate', async () => {
  const { storage, store } = fixture();
  const keys = Array.from({ length: 240 }, (_, i) => prefix + i);
  storage.getAllKeys.mockResolvedValue([...keys, 'remoteai.notes.v1:bob:one', 'remoteai.boards.v1:alice:two']);
  let inFlight = 0;
  storage.getItem.mockImplementation(async key => {
    inFlight++;
    await Promise.resolve();
    expect(inFlight).toBe(1);
    inFlight--;
    return key === keys[5] ? null : JSON.stringify({ id: key.slice(prefix.length) });
  });
  const records = await store.list();
  expect(records).toHaveLength(239);
  expect(records.at(-1)?.id).toBe('239');
  expect(storage.getItem.mock.calls.map(([key]) => key)).toEqual(keys);
});

it('retries transient reads only once and never hides a corrupt or inaccessible record', async () => {
  const { storage, store } = fixture();
  storage.getAllKeys.mockRejectedValueOnce(new Error('unavailable'));
  storage.getItem.mockRejectedValueOnce(new Error('released statement'));
  expect(await store.list()).toEqual([{ id: 'one' }]);
  expect(storage.getAllKeys).toHaveBeenCalledTimes(2);
  expect(storage.getItem).toHaveBeenCalledTimes(2);
  storage.getItem.mockClear().mockResolvedValueOnce('{');
  await expect(store.read('one')).rejects.toBeInstanceOf(SyntaxError);
  expect(storage.getItem).toHaveBeenCalledOnce();
  storage.getItem.mockClear().mockRejectedValue(new Error('unavailable'));
  await expect(store.list()).rejects.toThrow('unavailable');
  expect(storage.getItem).toHaveBeenCalledTimes(2);
});

it('keeps folder deletion writes in one transaction and does not replay failed writes', async () => {
  const { storage, store } = fixture();
  storage.multiSet.mockRejectedValue(new Error('failed write'));
  await expect(store.write([{ id: 'one' }, { id: 'two' }])).rejects.toThrow('failed write');
  expect(storage.multiSet).toHaveBeenCalledOnce();
  expect(storage.multiSet).toHaveBeenCalledWith([[prefix + 'one', '{"id":"one"}'], [prefix + 'two', '{"id":"two"}']]);
});
