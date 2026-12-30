import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatController } from '../../vendor/shared/remote-chat/client/controller';
import type { ConnectionEvents } from '../../vendor/shared/remote-chat/client/connection';
import { useChat } from './useChat';
import { historyVersion } from '../../vendor/shared/remote-chat/historySync';
import { pagedHistoryDelta } from '../../vendor/shared/remote-chat/testing/history';
import { basicChatHandshake } from '../../vendor/shared/remote-chat/testing/handshake';
import { SIDEBAR_EVENT } from '../../vendor/shared/remote-chat/sidebar';
import type { Thread } from './types';
import { checkFileUploadSize, DEFAULT_CHAT_POLICY, MIB, setChatConnectionMode, setChatPolicy }
  from '../../vendor/shared/remote-chat/policy';

interface Effect { dependencies: unknown[]; cleanup?: () => void }

const runtime = vi.hoisted(() => ({
  controller: undefined as ChatController | undefined,
  read: undefined as ChatController['snapshot'] | undefined,
  platform: 'android',
  effects: [] as Effect[],
  roots: [] as Effect[][],
  pending: [] as Array<() => void>,
  cursor: 0,
  listeners: new Set<(state: string) => void>(),
  state: 'active',
}));
vi.mock('react', () => ({
  useMemo: <T>(create: () => T) => create(),
  useState: () => [runtime.state === 'active', () => undefined],
  useSyncExternalStore: (_subscribe: unknown, snapshot: ChatController['snapshot']) => {
    runtime.read = snapshot;
    return snapshot();
  },
  useEffect: (effect: () => void | (() => void), dependencies: unknown[]) => {
    const index = runtime.cursor++;
    const previous = runtime.effects[index];
    if (previous && dependencies.every((value, offset) => Object.is(value, previous.dependencies[offset]))) return;
    runtime.pending.push(() => {
      previous?.cleanup?.();
      runtime.effects[index] = { dependencies, cleanup: effect() || undefined };
    });
  },
}));
vi.mock('react-native', () => ({
  Platform: { get OS() { return runtime.platform; } },
  AppState: {
    get currentState() { return runtime.state; },
    addEventListener: (_event: string, listener: (state: string) => void) => {
      runtime.listeners.add(listener);
      return { remove: () => runtime.listeners.delete(listener) };
    },
  },
  DeviceEventEmitter: { addListener: () => ({ remove: () => undefined }) },
}));
vi.mock('./controller', () => ({ ChatController: function Controller() { return runtime.controller; } }));
vi.mock('./backgroundConnection', () => ({ CHAT_SERVICE_STOPPED: 'chat-service-stopped' }));
vi.mock('./useChatCatalog', () => ({ useChatCatalog: () => ({}) }));

beforeEach(() => {
  vi.useFakeTimers(); runtime.state = 'active';
  runtime.platform = 'android';
  setChatPolicy(DEFAULT_CHAT_POLICY); setChatConnectionMode('offline');
});
afterEach(() => {
  for (const root of runtime.roots.splice(0)) for (const effect of root) effect.cleanup?.();
  runtime.effects = [];
  runtime.pending = []; runtime.cursor = 0;
  runtime.controller = undefined;
  runtime.read = undefined;
  runtime.listeners.clear();
  setChatPolicy(DEFAULT_CHAT_POLICY); setChatConnectionMode('offline');
  vi.useRealTimers();
});

function changeAppState(state: string) {
  runtime.state = state;
  for (const listener of runtime.listeners) listener(state);
}

function mount(healthy = false) {
  let events!: ConnectionEvents;
  let active = false;
  let attempts = 0;
  const stop = vi.fn(() => { active = false; events.mode('offline'); });
  const retryNow = vi.fn();
  const request = vi.fn(async (method: string, _body?: unknown): Promise<unknown> =>
    method === 'connect' ? basicChatHandshake : { data: [], nextCursor: null });
  const controller = new ChatController(callbacks => {
    events = callbacks;
    return {
      start: () => {
        if (active) return;
        active = true;
        attempts += 1;
        events.mode(healthy ? 'direct' : 'connecting');
        if (healthy) events.ready();
      },
      stop,
      retryNow,
      request: <T>(method: string, body?: unknown) => request(method, body) as Promise<T>,
    };
  });
  const session = { baseUrl: 'https://example.test', email: 'test@example.test',
    accessToken: 'access', refreshToken: 'refresh' };
  const effects: Effect[] = [];
  runtime.roots.push(effects);
  const render = (visible = true, selected = visible) => {
    runtime.controller = controller;
    runtime.effects = effects;
    runtime.cursor = 0;
    const result = useChat(session, 'device', visible, selected);
    runtime.pending.splice(0).forEach(effect => effect());
    return result;
  };
  render();
  return { controller, events, attempts: () => attempts, stop, request, retryNow, render };
}

it.each(['browser', 'background', 'inactive'])('retains chat and previews without polling during %s', async state => {
  const client = mount(true);
  await vi.advanceTimersByTimeAsync(0);
  const thread: Thread = { id: 'chat', cwd: '/project', preview: '', updatedAt: 1, turns: [
    { id: 'turn', status: 'inProgress', startedAt: Date.now(),
      items: [{ id: 'answer', type: 'agentMessage', text: 'Saved reply' }] },
  ] };
  client.request.mockResolvedValue(pagedHistoryDelta(thread));
  await client.controller.select(thread);
  const selected = client.controller.snapshot().selected;
  const dispose = vi.fn();
  client.controller.previewDownloads = { image: vi.fn(), text: vi.fn(), saveImage: vi.fn(), dispose };
  const refresh = vi.spyOn(client.controller, 'refreshSelected');
  if (state !== 'browser') changeAppState(state);
  client.render(state !== 'browser', true);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(client.controller.snapshot().selected).toBe(selected);
  expect(refresh).not.toHaveBeenCalled();
  expect(dispose).not.toHaveBeenCalled();
  expect(client.stop).not.toHaveBeenCalled();

  // Returning can synchronize slowly without replacing the resident messages with a loading screen.
  let finish!: (value: unknown) => void;
  client.request.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  if (state !== 'browser') changeAppState('active');
  client.render(true, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(refresh).toHaveBeenCalledOnce();
  expect(client.controller.snapshot()).toMatchObject({ selected, historyLoading: true });
  expect(client.controller.snapshot().selected?.turns).toHaveLength(1);
  const known = historyVersion(thread);
  expect(client.request).toHaveBeenLastCalledWith('request',
    expect.objectContaining({ operation: 'syncHistory', known }));
  const completed = { ...thread, turns: thread.turns?.map(turn => ({ ...turn, status: 'completed' })) };
  finish(pagedHistoryDelta(completed, known));
  await vi.advanceTimersByTimeAsync(0);
  expect(client.controller.snapshot().historyLoading).toBe(false);
  expect(client.controller.snapshot().selected?.turns).toEqual(completed.turns);

  client.render(false, false);
  expect(client.controller.snapshot().selected?.turns).toBeUndefined();
  expect(dispose).toHaveBeenCalledOnce();
});

it('keeps streaming without queuing background Android renders and resumes with the latest reply', async () => {
  const client = mount(true);
  await vi.advanceTimersByTimeAsync(0);
  const thread: Thread = { id: 'chat', cwd: '/project', preview: '', updatedAt: 1, turns: [
    { id: 'turn', status: 'inProgress', items: [{ id: 'answer', type: 'agentMessage', text: 'A' }] },
  ] };
  client.request.mockResolvedValue(pagedHistoryDelta(thread));
  await client.controller.select(thread);
  changeAppState('background');
  const paused = client.render().state;
  const read = runtime.read!;
  const published = new Set([paused]);
  const off = client.controller.subscribe(() => published.add(read()));
  const notice = vi.fn();
  const offEvents = client.controller.subscribeEvents(notice);
  for (let i = 0; i < 400; i++) {
    client.events.event({ method: 'item/agentMessage/delta',
      params: { threadId: 'chat', turnId: 'turn', itemId: 'answer', delta: 'x' } });
    client.events.event({ method: 'thread/tokenUsage/updated',
      params: { threadId: 'chat', tokenUsage: { total: { totalTokens: i } } } });
  }
  const done = { method: 'turn/completed', params: { threadId: 'chat',
    turn: { id: 'turn', status: 'completed', items: [] } } };
  client.events.event(done);
  expect(notice).toHaveBeenCalledWith(done);
  expect(published.size).toBe(1);
  expect(paused.selected?.turns?.[0].items[0].text).toBe('A');
  const latest = client.controller.snapshot().selected;
  expect(latest?.turns?.[0].items[0].text).toBe('A' + 'x'.repeat(400));
  expect(latest?.turns?.[0].status).toBe('completed');
  off(); offEvents();
  changeAppState('active');
  expect(client.render().state.selected).toBe(latest);
  expect(runtime.read!()).toBe(client.controller.snapshot());
  expect(client.stop).not.toHaveBeenCalled();
});

it('still publishes connection and unread badge changes while Android mounting is paused', async () => {
  const client = mount(true);
  await vi.advanceTimersByTimeAsync(0);
  changeAppState('background');
  client.render();
  const read = runtime.read!;
  const sidebar = (revision: number, unreadCount: number) => client.events.event({ method: SIDEBAR_EVENT,
    params: { revision, unreadCount, threads: {}, readState: {} } });
  sidebar(1, 0);
  const first = read();
  expect(first.sidebar.revision).toBe(1);
  sidebar(2, 0);
  expect(read()).toBe(first);
  sidebar(3, 2);
  expect(read().sidebar.unreadCount).toBe(2);
  client.events.mode('relay');
  expect(read().mode).toBe('relay');
  client.events.error('disconnected');
  expect(read().connectionIssue).toBe('disconnected');
});

it('leaves the iOS background subscription live', async () => {
  runtime.platform = 'ios';
  const client = mount(true);
  await vi.advanceTimersByTimeAsync(0);
  changeAppState('background');
  client.render();
  client.controller.chooseDraftProject({ cwd: '/next', label: 'Next' });
  expect(runtime.read!()).toBe(client.controller.snapshot());
  expect(runtime.read!().draftProject?.cwd).toBe('/next');
});

it('keeps previews when backgrounded from the browser and releases them on device switch', async () => {
  const client = mount(true);
  await vi.advanceTimersByTimeAsync(0);
  const dispose = vi.fn();
  client.controller.previewDownloads = { image: vi.fn(), text: vi.fn(), saveImage: vi.fn(), dispose };
  client.render(false, true);
  expect(dispose).not.toHaveBeenCalled();
  changeAppState('background');
  client.render(false, true);
  expect(dispose).not.toHaveBeenCalled();
  client.render(false, false);
  expect(dispose).toHaveBeenCalledOnce();
});

it('retries immediately on foreground return while the transport is waiting for automatic retry', () => {
  const client = mount();
  changeAppState('background');
  client.events.mode('offline');
  client.events.retryAt?.(Date.now() + 30_000);
  changeAppState('active');
  expect(client.attempts()).toBe(2);
  expect(client.controller.snapshot()).toMatchObject({ connecting: true, retryAt: null });
  expect(client.stop).toHaveBeenCalledOnce();
});

it('preserves the live P2P session when returning from background', async () => {
  const client = mount(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(client.controller.snapshot().ready).toBe(true);
  changeAppState('background');
  changeAppState('active');
  expect(client.attempts()).toBe(1);
  expect(client.stop).not.toHaveBeenCalled();
  expect(client.request.mock.calls.filter(([method]) => method === 'connect')).toHaveLength(1);
});

it('leaves an in-progress reconnection running when the app becomes active', () => {
  const client = mount();
  changeAppState('background');
  changeAppState('active');
  expect(client.attempts()).toBe(1);
  expect(client.stop).not.toHaveBeenCalled();
});

it('resumes a background socket retry even when the retained chat is already ready', async () => {
  const client = mount(true);
  await vi.advanceTimersByTimeAsync(0);
  client.retryNow.mockClear();
  changeAppState('background');
  client.events.mode('connecting');
  changeAppState('active');
  expect(client.retryNow).toHaveBeenCalledOnce();
  expect(client.controller.snapshot().ready).toBe(true);
  expect(client.stop).not.toHaveBeenCalled();
  expect(client.request.mock.calls.filter(([method]) => method === 'connect')).toHaveLength(1);
});

it('keeps the connection and chat state when another device is selected', async () => {
  const client = mount(true);
  await vi.advanceTimersByTimeAsync(0);
  client.controller.chooseDraftProject({ cwd: '/project', label: 'Project' });
  const refresh = vi.spyOn(client.controller, 'refreshSelected');
  client.render(false);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(refresh).not.toHaveBeenCalled();
  expect(client.stop).not.toHaveBeenCalled();
  expect(client.render().state.draftProject?.cwd).toBe('/project');
  expect(refresh).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(90_000);
  expect(refresh).toHaveBeenCalledOnce();
  expect(client.attempts()).toBe(1);
  expect(client.request.mock.calls.filter(([method]) => method === 'connect')).toHaveLength(1);
});

it('resumes a retained device without polling its history while another device is visible', async () => {
  const client = mount(true);
  await vi.advanceTimersByTimeAsync(0);
  client.render(false);
  const refresh = vi.spyOn(client.controller, 'refreshSelected');
  changeAppState('background');
  changeAppState('active');
  await vi.advanceTimersByTimeAsync(30_000);
  expect(client.controller.snapshot().ready).toBe(true);
  expect(client.stop).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});

it('restores upload limits when switching from direct A to relay B and back to retained A', async () => {
  setChatPolicy({ ...DEFAULT_CHAT_POLICY, fileUploadMaxMb: 1 });
  const direct = mount(true);
  await vi.advanceTimersByTimeAsync(0);
  direct.render();
  expect(() => checkFileUploadSize(2 * MIB)).not.toThrow();
  direct.render(false);
  const relay = mount(true);
  relay.events.mode('relay');
  relay.render();
  expect(() => checkFileUploadSize(2 * MIB)).toThrow('1 MB');
  relay.render(false);
  direct.render();
  expect(() => checkFileUploadSize(2 * MIB)).not.toThrow();
  expect(direct.attempts()).toBe(1);
  expect(direct.stop).not.toHaveBeenCalled();
});

it('ignores hidden reconnects in both directions and resets limits when leaving chat', async () => {
  setChatPolicy({ ...DEFAULT_CHAT_POLICY, fileUploadMaxMb: 1 });
  const direct = mount(true);
  await vi.advanceTimersByTimeAsync(0);
  direct.render(false);
  const relay = mount(true);
  relay.events.mode('relay');
  relay.render();
  for (const mode of ['offline', 'connecting', 'direct'] as const) {
    direct.events.mode(mode); direct.render(false);
    expect(() => checkFileUploadSize(2 * MIB)).toThrow('1 MB');
  }
  relay.render(false); direct.render();
  for (const mode of ['offline', 'connecting', 'relay'] as const) {
    relay.events.mode(mode); relay.render(false);
    expect(() => checkFileUploadSize(2 * MIB)).not.toThrow();
  }
  direct.render(false);
  expect(() => checkFileUploadSize(2 * MIB)).toThrow('1 MB');
});
