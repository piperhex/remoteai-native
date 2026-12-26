import { beforeEach, expect, it, vi } from 'vitest';
import { RemoteComposerSettings } from '../../vendor/shared/remote-chat/client/composerSettings';
import { initialChatState, type ChatState, type Thread } from '../../vendor/shared/remote-chat/client/types';
import type { ComposerSettings, ComposerSnapshot } from '../../vendor/shared/remote-chat/composer';

const thread = (id: string): Thread => ({ id, preview: id, cwd: '', updatedAt: 1 });
const models = [{ id: 'model', model: 'model', displayName: 'Model', isDefault: true,
  defaultReasoningEffort: 'low', supportedReasoningEfforts: ['low', 'high', 'xhigh'].map(reasoningEffort =>
    ({ reasoningEffort, description: '' })) }];
let state: ChatState;
let composer: RemoteComposerSettings;
let saved: Map<string | null, ComposerSnapshot>;
const request = vi.fn();
const snapshot = (threadId: string | null, effort = 'high', revision = 1): ComposerSnapshot => ({
  threadId, models, settings: { model: 'model', effort, access: 'workspace-write' }, revision,
});
beforeEach(() => {
  state = { ...initialChatState(), ready: true };
  saved = new Map([[null, snapshot(null, 'low')], ['a', snapshot('a')], ['b', snapshot('b', 'xhigh')]]);
  request.mockReset().mockImplementation(async (body: {
    operation: string; threadId: string | null; settings?: Partial<ComposerSettings>;
  }) => {
    const current = saved.get(body.threadId) ?? snapshot(body.threadId, 'low');
    if (body.operation === 'models') return { data: models, nextCursor: null, composer: current };
    const updated = { ...current, revision: current.revision + 1, settings: { ...current.settings, ...body.settings } };
    saved.set(body.threadId, updated); return updated;
  });
  composer = new RemoteComposerSettings({ snapshot: () => state, ready: () => state.ready,
    update: patch => { state = { ...state, ...patch }; }, request });
});

async function select(id: string) { state.selected = thread(id); await composer.select(); }

function withSpeed(id: string | null, speed: ComposerSettings['speed'], revision = 1) {
  const record = snapshot(id, 'high', revision);
  return { ...record, speedByThread: true, settings: { ...record.settings, speed } };
}

it('separates speed across navigation, a delayed save and a phone-created thread', async () => {
  saved.set(null, withSpeed(null, 'ultrafast'));
  saved.set('a', withSpeed('a', 'normal'));
  saved.set('b', withSpeed('b', 'ultrafast'));
  await composer.load(); await select('a');
  let finish!: (value: ComposerSnapshot) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  composer.set({ speed: 'fast' });
  await select('b');
  finish(withSpeed('a', 'fast', 2));
  composer.receive(withSpeed('a', 'normal', 3));
  await Promise.resolve();
  expect(state.settings.speed).toBe('ultrafast');
  expect(request).toHaveBeenCalledWith({ operation: 'composerSet', threadId: 'a', settings: { speed: 'fast' } });
  const previous = { ...state.settings, speed: 'normal' as const };
  state.selected = null;
  await composer.select(previous);
  await vi.waitFor(() => expect(state.settingsBusy).toBe(false));
  expect(state.settings.speed).toBe('ultrafast');
  const draft = state.settings;
  composer.receive(withSpeed(null, 'fast', 20));
  await composer.created('created', draft);
  expect(saved.get('created')?.settings.speed).toBe('ultrafast');
  expect(state.settings.speed).toBe('fast');
});

it('routes CLI speed changes and retries to the agent without changing the underlying Codex thread', async () => {
  saved.set(null, withSpeed(null, 'normal'));
  saved.set('a', withSpeed('a', 'fast'));
  saved.set('route-one', withSpeed('route-one', 'normal'));
  saved.set('route-two', withSpeed('route-two', 'fast'));
  composer.selectAgentRoute('route-one');
  await composer.load(); await select('a');
  await vi.waitFor(() => expect(state.agentSpeed?.value).toBe('normal'));
  state.ready = false; composer.reset();
  composer.setAgentSpeed('route-one', 'ultrafast');
  composer.selectAgentRoute('route-two');
  state.ready = true;
  await composer.load(); composer.selectAgentRoute('route-two'); composer.retry();
  await vi.waitFor(() => expect(saved.get('route-one')?.settings.speed).toBe('ultrafast'));
  expect(state.agentSpeed).toMatchObject({ threadId: 'route-two', value: 'fast' });
  composer.receive(withSpeed('route-one', 'normal', 5));
  expect(state.agentSpeed?.value).toBe('fast');
  composer.receive(withSpeed('route-two', 'ultrafast', 5));
  expect(state.agentSpeed?.value).toBe('ultrafast');
  expect(state.settings.speed).toBe('fast');
  expect(saved.get(null)?.settings.speed).toBe('normal');
});

it('never writes a CLI route or copies speed into a created thread on a host with global speed', async () => {
  const old = snapshot(null);
  old.settings.speed = 'fast';
  saved.set(null, old);
  await composer.load(); composer.selectAgentRoute('unsupported');
  composer.setAgentSpeed('unsupported', 'ultrafast');
  await composer.created('new', state.settings);
  expect(request).toHaveBeenCalledTimes(2);
  expect(saved.get('new')?.settings.speed).toBeUndefined();
  expect(state.agentSpeed).toBeUndefined();
});

it('waits for per-thread support before replaying an offline speed change to a reconnected host', async () => {
  saved.set(null, withSpeed(null, 'normal'));
  saved.set('a', withSpeed('a', 'fast'));
  await composer.load(); await select('a');
  state.ready = false; composer.reset();
  composer.set({ speed: 'ultrafast' });
  state.selected = null;
  const legacy = snapshot(null);
  legacy.settings.speed = 'normal';
  saved.set(null, legacy);
  request.mockClear();
  state.ready = true;
  composer.retry();
  await composer.load();
  expect(request).toHaveBeenCalledTimes(1);
  expect(saved.get('a')?.settings.speed).toBe('fast');
  expect(state.settings.speed).toBe('normal');
  composer.reset();
  saved.set(null, withSpeed(null, 'normal'));
  await composer.load(); composer.retry();
  await vi.waitFor(() => expect(saved.get('a')?.settings.speed).toBe('ultrafast'));
  expect(state.settings.speed).toBe('normal');
});

it('ignores another PC conversation and global legacy events after scoped synchronization', async () => {
  await composer.load(); await select('a');
  composer.receive(snapshot(null, 'low', 100));
  composer.receive(snapshot('pc', 'low', 101));
  const legacy = snapshot(null, 'low', 102); delete legacy.threadId;
  composer.receive(legacy);
  expect(state.settings.effort).toBe('high');
  composer.receive(snapshot('a', 'xhigh', 3));
  expect(state.settings.effort).toBe('xhigh');
});

it('keeps a slow save on its original conversation while another conversation is opened', async () => {
  await composer.load(); await select('a');
  let finish!: (value: ComposerSnapshot) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  composer.set({ effort: 'xhigh' });
  await select('b');
  expect(state.settings.effort).toBe('xhigh');
  finish(snapshot('a', 'xhigh', 2));
  await vi.waitFor(() => expect(state.settingsBusy).toBe(false));
  expect(state.selected?.id).toBe('b');
  expect(request).toHaveBeenCalledWith({ operation: 'composerSet', threadId: 'a', settings: { effort: 'xhigh' } });
});

it('blocks sending during a delayed read and keeps newer events ahead of the stale response', async () => {
  await composer.load();
  let finish!: (value: unknown) => void;
  request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const selecting = select('a');
  expect(state.settingsBusy).toBe(true);
  composer.receive(snapshot('a', 'high', 3));
  expect(state.settingsBusy).toBe(true);
  finish({ composer: snapshot('a', 'low', 2) }); await selecting;
  expect(state.settings.effort).toBe('high');
  expect(state.settingsBusy).toBe(false);
});

it('uses the current choice for a new draft and saves a phone-created conversation separately', async () => {
  await composer.load(); await select('a');
  composer.set({ access: 'danger-full-access' });
  await vi.waitFor(() => expect(state.settingsBusy).toBe(false));
  const selection = { ...state.settings };
  state.selected = null;
  await composer.select(selection);
  await vi.waitFor(() => expect(state.settingsBusy).toBe(false));
  expect(state.settings.effort).toBe('high');
  expect(state.settings.access).toBe('danger-full-access');
  state.selected = thread('created');
  await composer.created('created', selection);
  expect(saved.get('created')?.settings.effort).toBe('high');
  expect(saved.get(null)?.settings.effort).toBe('high');
  expect(saved.get('created')?.settings.access).toBe('danger-full-access');
  expect(saved.get(null)?.settings.access).toBe('danger-full-access');
});

it('retries offline edits in their original scope and ignores responses from before reconnecting', async () => {
  await composer.load(); await select('a');
  state.ready = false; composer.reset(); composer.set({ effort: 'xhigh' });
  await select('b');
  state.ready = true; await composer.load(); composer.retry();
  await vi.waitFor(() => expect(saved.get('a')?.settings.effort).toBe('xhigh'));
  expect(state.selected?.id).toBe('b');
  expect(state.settings.effort).toBe('xhigh');
});

it('does not deadlock reads when rapidly switching back to a conversation still loading', async () => {
  await composer.load();
  const finish = new Map<string, (value: unknown) => void>();
  request.mockImplementation((body: { threadId: string }) => new Promise(resolve => finish.set(body.threadId, resolve)));
  const a = select('a'); const b = select('b'); const back = select('a');
  finish.get('a')!({ composer: snapshot('a') });
  finish.get('b')!({ composer: snapshot('b', 'low') });
  await Promise.all([a, b, back]);
  expect(state.selected?.id).toBe('a');
  expect(state.settings.effort).toBe('high');
  expect(state.settingsBusy).toBe(false);
});
