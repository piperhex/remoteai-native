import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createNativeSnapshots, NATIVE_SNAPSHOT_INTERVAL_MS }
  from '../../vendor/shared/project-browser/nativeSnapshots';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const snapshot = (revision: number) => ({ tabs: [], activePath: `/project/draft-${revision}.ts` });

it('sends the initial checkpoint immediately so a prepared browser can be presented', () => {
  const send = vi.fn();
  const publisher = createNativeSnapshots('/project', send);
  const initial = snapshot(0);
  publisher.publish(initial);
  expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'snapshot', cwd: '/project', id: 1, snapshot: initial });
  publisher.acknowledge(1);
  publisher.publish(initial);
  vi.runAllTimers();
  expect(send).toHaveBeenCalledOnce();
});

it('keeps only the latest edit while native delivery is slow, without growing a message queue', () => {
  const send = vi.fn();
  const publisher = createNativeSnapshots('/project', send);
  publisher.publish(snapshot(0));
  for (let revision = 1; revision <= 1000; revision++) publisher.publish(snapshot(revision));
  vi.advanceTimersByTime(60_000);
  expect(send).toHaveBeenCalledOnce();
  publisher.acknowledge(1000);
  expect(send).toHaveBeenCalledOnce();
  publisher.acknowledge(1);
  expect(send).toHaveBeenLastCalledWith({ type: 'snapshot', cwd: '/project', id: 2, snapshot: snapshot(1000) });
  expect(send).toHaveBeenCalledTimes(2);
  publisher.acknowledge(1);
  expect(send).toHaveBeenCalledTimes(2);
});

it('coalesces edits even when the native side acknowledges every message immediately', () => {
  const send = vi.fn();
  const publisher = createNativeSnapshots('/project', send);
  publisher.publish(snapshot(0));
  publisher.acknowledge(1);
  for (let revision = 1; revision <= 20; revision++) publisher.publish(snapshot(revision));
  vi.advanceTimersByTime(NATIVE_SNAPSHOT_INTERVAL_MS - 1);
  expect(send).toHaveBeenCalledOnce();
  publisher.publish(snapshot(21));
  vi.advanceTimersByTime(1);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ id: 2, snapshot: snapshot(21) }));
  publisher.acknowledge(2);
  vi.runAllTimers();
  expect(send).toHaveBeenCalledTimes(2);
});

it('drops pending checkpoints and timers when closing or replacing a renderer', () => {
  const send = vi.fn();
  const publisher = createNativeSnapshots('/project', send);
  publisher.publish(snapshot(0));
  publisher.acknowledge(1);
  publisher.publish(snapshot(1));
  expect(vi.getTimerCount()).toBe(1);
  publisher.dispose();
  expect(vi.getTimerCount()).toBe(0);
  publisher.publish(snapshot(2));
  publisher.acknowledge(1);
  vi.runAllTimers();
  expect(send).toHaveBeenCalledOnce();
});
