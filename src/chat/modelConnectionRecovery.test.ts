import { afterEach, expect, it, vi } from 'vitest';
import { ChatController } from '../../vendor/shared/remote-chat/client/controller';
import { chatHandshake } from '../../vendor/shared/remote-chat/handshake';
import { COMPOSER_EVENT, DEFAULT_COMPOSER } from '../../vendor/shared/remote-chat/composer';

afterEach(() => vi.useRealTimers());

it('recovers from a pushed model catalog without polling or reconnecting', async () => {
  vi.useFakeTimers();
  let push!: (event: unknown) => void;
  const request = vi.fn(async (method: string, body?: Record<string, unknown>) => {
    if (method === 'connect') return { ...chatHandshake, directorySyncV1: false, approvals: [] };
    if (body?.operation === 'models') throw new Error('Model catalog unavailable');
    return { data: [], nextCursor: null };
  });
  const controller = new ChatController(events => ({
    start() { push = events.event; events.mode('relay'); events.ready(); }, stop() {},
    request: async <T>(method: string, body?: Record<string, unknown>) => await request(method, body) as T,
  }));
  controller.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(controller.snapshot()).toMatchObject({ ready: true, error: '', settingsBusy: true,
    settingsError: 'Model catalog unavailable' });
  const initialCalls = request.mock.calls.length;
  await vi.advanceTimersByTimeAsync(30_000);
  expect(request).toHaveBeenCalledTimes(initialCalls);
  const models = [{ id: 'test', model: 'test', displayName: 'test' }];
  push({ method: COMPOSER_EVENT, params: { revision: 1, models, settings: { ...DEFAULT_COMPOSER, model: 'test' } } });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(controller.snapshot()).toMatchObject({ ready: true, settingsBusy: false, settingsError: '', models });
  expect(request).toHaveBeenCalledTimes(initialCalls);
  expect(request.mock.calls.filter(([, body]) => body?.operation === 'models')).toHaveLength(1);
  expect(request.mock.calls.filter(([method]) => method === 'connect')).toHaveLength(1);
  controller.stop();
  expect(vi.getTimerCount()).toBe(0);
});

it('cancels pending model recovery when stopped', async () => {
  vi.useFakeTimers();
  const request = vi.fn(async (method: string, body?: Record<string, unknown>) => {
    if (method === 'connect') return { ...chatHandshake, directorySyncV1: false, approvals: [] };
    if (body?.operation === 'models') throw new Error('Model catalog unavailable');
    return { data: [], nextCursor: null };
  });
  const controller = new ChatController(events => ({
    start() { events.mode('relay'); events.ready(); }, stop() {},
    request: async <T>(method: string, body?: Record<string, unknown>) => await request(method, body) as T,
  }));
  controller.start();
  await vi.advanceTimersByTimeAsync(0);
  controller.stop();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(request.mock.calls.filter(([, body]) => body?.operation === 'models')).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(0);
});
