import { afterEach, expect, it, vi } from 'vitest';
import { mapFileDrop } from './mapFileDrop';

const file = { state: 'file', name: 'release.RMIND', size: 2, uri: 'file:///cache/temp' } as const;
function setup() {
  const send = vi.fn(), release = vi.fn(), read = vi.fn(async () => Uint8Array.of(1, 2));
  return { ...mapFileDrop(send, read, release), read, release, send };
}

afterEach(() => { vi.useRealTimers(); });

it('exposes only a one-use descriptor to the WebView and releases the file after reading', async () => {
  const { send, receive, read, readDrop, release } = setup();
  receive({ state: 'over' });
  receive({ state: 'leave' });
  receive(file);
  expect(send.mock.calls.map(([message]) => message)).toEqual([
    { type: 'mapDrag', dragging: true }, { type: 'mapDrag', dragging: false },
    { type: 'nativeMapDrop', file: { name: file.name, size: file.size, token: 1 } },
  ]);
  await expect(readDrop(file.uri)).rejects.toThrow('fileError');
  expect(read).not.toHaveBeenCalled();
  const result = readDrop(1);
  await expect(readDrop(1)).rejects.toThrow('fileError');
  await expect(result).resolves.toMatchObject({ name: file.name, bytes: Uint8Array.of(1, 2) });
  expect(read).toHaveBeenCalledWith(file.uri, 2);
  expect(release).toHaveBeenCalledExactlyOnceWith(file.uri);
});

it('cleans up superseded, declined, failed, oversized and abandoned imports', async () => {
  vi.useFakeTimers();
  const { send, receive, read, readDrop, release, close } = setup();
  receive(file);
  receive({ ...file, name: 'test.xmind', size: 16 * 1024 * 1024 + 1 });
  await expect(readDrop(1)).rejects.toThrow('fileError');
  await expect(readDrop(2)).rejects.toThrow('mapFileTooLarge');
  expect(read).not.toHaveBeenCalled();
  receive(file);
  vi.advanceTimersByTime(10_000);
  await expect(readDrop(3)).rejects.toThrow('fileError');
  receive(file);
  read.mockRejectedValueOnce(new Error('unavailable'));
  await expect(readDrop(4)).rejects.toThrow('unavailable');
  receive(file);
  close();
  await expect(readDrop(5)).rejects.toThrow('fileError');
  receive({ state: 'mapFileType' });
  expect(send).toHaveBeenLastCalledWith({ type: 'hint', key: 'mapFileType' });
  expect(release).toHaveBeenCalledTimes(5);
});
