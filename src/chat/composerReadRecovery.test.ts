import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RemoteComposerSettings } from '../../vendor/shared/remote-chat/client/composerSettings';
import { initialChatState, type ChatState } from '../../vendor/shared/remote-chat/client/types';
import type { ComposerSnapshot } from '../../vendor/shared/remote-chat/composer';

const snapshot: ComposerSnapshot = { revision: 1, threadId: null,
  models: [{ id: 'model', model: 'model', displayName: 'Model', isDefault: true,
    defaultReasoningEffort: 'high', supportedReasoningEfforts: [{ reasoningEffort: 'high', description: '' }] }],
  settings: { model: 'model', effort: 'high', access: 'workspace-write' } };
const response = { data: snapshot.models, composer: snapshot };
let state: ChatState;
let composer: RemoteComposerSettings;
const request = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  state = { ...initialChatState(), ready: true };
  request.mockReset().mockRejectedValue(new Error('Catalog unavailable'));
  composer = new RemoteComposerSettings({ snapshot: () => state, ready: () => state.ready,
    update: patch => { state = { ...state, ...patch }; }, request });
});
afterEach(() => { composer.reset(); vi.useRealTimers(); });

it('waits for a push or an explicit single-flight read after a model failure', async () => {
  await expect(composer.load()).rejects.toThrow('Catalog unavailable');
  let finish!: (value: typeof response) => void;
  request.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  composer.retry();
  composer.retry();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(request).toHaveBeenCalledOnce();
  expect(state).toMatchObject({ settingsBusy: true, settingsError: 'Catalog unavailable' });
  const reads = [composer.load(), composer.load()];
  expect(request).toHaveBeenCalledTimes(2);
  expect(state.settingsBusy).toBe(true);
  finish(response);
  await Promise.all(reads);
  expect(state).toMatchObject({ settingsBusy: false, settingsError: '', models: snapshot.models });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(request).toHaveBeenCalledTimes(2);
});

it('recovers from a PC update without issuing another read', async () => {
  request.mockResolvedValueOnce(response);
  await composer.load();
  await expect(composer.load()).rejects.toThrow('Catalog unavailable');
  composer.receive({ ...snapshot, revision: 2, syncing: true });
  expect(state.settingsBusy).toBe(true);
  composer.receive({ ...snapshot, revision: 3 });
  expect(state).toMatchObject({ settingsBusy: false, settingsError: '' });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(request).toHaveBeenCalledTimes(2);
});

it('discards a late failure after disconnect instead of starting another retry', async () => {
  let fail!: (error: Error) => void;
  request.mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
  const loading = composer.load().catch(() => undefined);
  composer.reset();
  state.ready = false;
  fail(new Error('Disconnected'));
  await loading;
  await vi.advanceTimersByTimeAsync(30_000);
  expect(request).toHaveBeenCalledOnce();
  expect(state.settingsError).toBe('');
  expect(vi.getTimerCount()).toBe(0);
});

it('supersedes a passive read and a previous click without retrying a failed refresh on a timer', async () => {
  let finish!: (value: typeof response) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const loading = composer.load();
  const refreshes = [composer.refreshModels(), composer.refreshModels()];
  expect(request.mock.calls.map(([body]) => body.operation)).toEqual(['models', 'modelsRefresh', 'modelsRefresh']);
  finish(response);
  await loading;
  await Promise.all(refreshes.map(pending => pending.catch(() => undefined)));
  expect(request).toHaveBeenLastCalledWith({ operation: 'modelsRefresh', threadId: null });
  expect(request).toHaveBeenCalledTimes(3);
  expect(state.settingsError).toBe('Catalog unavailable');
  request.mockResolvedValue(response);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(request).toHaveBeenCalledTimes(3);
  expect(state.settingsError).toBe('Catalog unavailable');
  await composer.refreshModels();
  expect(request).toHaveBeenCalledTimes(4);
  expect(request).toHaveBeenLastCalledWith({ operation: 'modelsRefresh', threadId: null });
  expect(state).toMatchObject({ settingsBusy: false, settingsError: '' });
});

it('drops obsolete discovery results and errors when the connection is reset', async () => {
  let finish!: (value: typeof response) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const loading = composer.load();
  const refreshing = composer.refreshModels();
  composer.reset();
  finish(response);
  await Promise.all([loading, refreshing]);
  expect(request).toHaveBeenCalledTimes(2);
  expect(state.settingsError).toBe('');
  expect(vi.getTimerCount()).toBe(0);
});

it('ignores a late refresh and allows sending with a backup after official discovery times out', async () => {
  let finish!: (value: typeof response) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ ...response, composer: { ...snapshot, catalogTimedOut: true } });
  const previous = composer.refreshModels();
  await composer.refreshModels();
  finish({ data: [], composer: { ...snapshot, models: [], revision: 99 } });
  await previous;
  await vi.advanceTimersByTimeAsync(30_000);
  expect(request).toHaveBeenCalledTimes(2);
  expect(state).toMatchObject({ models: snapshot.models, settingsBusy: false,
    settingsError: 'client.chat.loadingModelsTimedOutPleaseTryAgain' });
  composer.receive({ ...snapshot, revision: 2 });
  expect(state.settingsError).toBe('');
});
