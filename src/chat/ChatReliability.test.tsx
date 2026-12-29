import React, { Children, isValidElement, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatTaskStatus } from './ChatTaskStatus';
import { ChatConnectionHealth } from './ChatConnectionHealth';
import { initialChatState, type ChatState } from './types';
import { ConnectionAttempts } from '../../vendor/shared/remote-chat/connectionAttempts';
import { ChatConnectionAttempts } from './ChatConnectionAttempts';

const hooks = vi.hoisted(() => ({
  useRef: vi.fn((current: unknown) => ({ current })),
  useState: vi.fn((initial: unknown) => [initial, vi.fn()]),
}));
vi.mock('../i18n', async () => ({ ...await vi.importActual<typeof import('../i18n')>('../i18n'), useLanguage() {} }));
vi.mock('react', async () => ({ ...await vi.importActual<typeof import('react')>('react'),
  ...hooks,
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
}));
vi.mock('react-native', () => ({ Pressable: 'Pressable', View: 'View', Text: 'Text',
  Platform: { OS: 'android' },
  StyleSheet: { create: <T,>(value: T) => value } }));
vi.mock('../components/BottomSheet', () => ({ BottomSheet: 'BottomSheet' }));
vi.mock('../components/SheetScrollView', () => ({ SHEET_HORIZONTAL_PADDING: 20 }));
vi.mock('../components/IndicatorScrollView', () => ({ IndicatorScrollView: 'IndicatorScrollView' }));
vi.mock('@expo/vector-icons/Feather', () => ({ default: 'Icon' }));
beforeEach(() => vi.stubGlobal('React', React));
afterEach(() => vi.unstubAllGlobals());

function text(node: ReactNode): string {
  return Children.toArray(node).map(child => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return String(child);
    if (typeof child.type === 'function') {
      const component = child.type as (props: { children?: ReactNode }) => ReactNode;
      return text(component(child.props));
    }
    return text(child.props.children);
  }).join(' ');
}

it('renders the native connection check within the compact sheet width', () => {
  const view = ChatConnectionHealth({ state: { ...initialChatState(), mode: 'relay', ready: true },
    device: { online: true }, reconnect: vi.fn(), close: vi.fn() });
  expect(view.props.maxWidth).toBe(400);
  const content = text(view);
  expect(content).toContain('已通过中转连接');
  expect(content).toContain('聊天可正常使用');
  expect(content).toContain('电脑聊天');
  expect(content).toContain('Relay 和 P2P 尝试日志');
  expect(content).toContain('连接正常，可以发送任务');
  expect(content).toContain('中转不会阻止 AI 执行。');
  expect(content).toContain('本机公网 IP 和端口');
  expect(content).toContain('电脑公网 IP 和端口');
  expect(content.match(/尚未识别/g)).toHaveLength(2);
});

it('returns one level when Android delivers the same Back press again after rendering the overview', () => {
  const close = vi.fn();
  const setShowAttempts = vi.fn();
  const lastBack = { current: -Infinity };
  const render = (open: boolean) => {
    hooks.useState.mockReturnValueOnce([open, setShowAttempts]);
    hooks.useRef.mockReturnValueOnce(lastBack);
    return ChatConnectionHealth({ state: initialChatState(), reconnect: vi.fn(), close }).props;
  };
  const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
  try {
    render(true).onBack();
    expect(setShowAttempts).toHaveBeenCalledWith(false);
    const overview = render(false);
    expect(overview.onBack).toBeUndefined();
    now.mockReturnValue(1045);
    overview.onHide();
    expect(close).not.toHaveBeenCalled();
    expect(overview.onClose).toBe(close);
    now.mockReturnValue(1300);
    overview.onHide();
    expect(close).toHaveBeenCalledOnce();
  } finally { now.mockRestore(); }
});

it('renders the attempt contents and captured addresses even after switching routes', () => {
  const source = new ConnectionAttempts();
  const render = () => text(ChatConnectionAttempts({ source }));
  expect(render()).toContain('暂无连接尝试记录');
  source.openRelay('wss://relay.example.test:8443/device-chat');
  source.beginDirect();
  source.addressAttempt({ kind: 'unreachable',
    endpoints: { remote: { host: '2001:db8::8', port: 42123, protocol: 'tcp' } } });
  source.mode('relay');
  source.mode('direct', undefined, 'mesh');
  const content = render();
  expect(content).toContain('P2P · WebRTC');
  expect(content).toContain('P2P · EasyTier');
  expect(content).toContain('Relay · WebSocket');
  expect(content).toContain('wss://relay.example.test:8443');
  expect(content).toContain('此地址连接失败');
  expect(content).toContain('[2001:db8::8]:42123 · TCP');
  expect(content).toContain('暂未获取地址');
});

it('renders detected endpoints on native with complete IPv6 addresses and ports', () => {
  const view = ChatConnectionHealth({ state: { ...initialChatState(), publicEndpoints: {
    local: [{ host: '203.0.113.8', port: 42123, protocol: 'udp' }],
    remote: [{ host: '2001:db8:1234:5678:abcd:ef01:2345:6789', port: 65535, protocol: 'tcp' }],
  } }, device: { online: true }, reconnect: vi.fn(), close: vi.fn() });
  const content = text(view);
  expect(content).toContain('203.0.113.8:42123 · UDP');
  expect(content).toContain('[2001:db8:1234:5678:abcd:ef01:2345:6789]:65535 · TCP');
  expect(content).not.toContain('尚未识别');
});

it('shows the active P2P pair separately and hides it immediately on relay or reconnect', () => {
  const attempts = new ConnectionAttempts();
  const state: ChatState = { ...initialChatState(), mode: 'direct', ready: true, directEndpoints: {
    local: { host: '192.168.1.4', port: 45678, protocol: 'tcp' },
    remote: { host: '2001:db8:1234:5678:abcd:ef01:2345:6789', port: 65535, protocol: 'tcp' },
  } };
  const render = () => text(ChatConnectionHealth({ state, attempts,
    device: { online: true }, reconnect: vi.fn(), close: vi.fn() }));
  expect(render()).toContain('当前 P2P 连接');
  expect(render()).not.toMatch(/WebRTC|EasyTier/);
  attempts.mode('direct', state.directEndpoints, 'rtc');
  attempts.beginDirect(true, 'mesh');
  expect(render()).toContain('当前 P2P 连接 WebRTC');
  expect(render()).not.toContain('EasyTier');
  attempts.directEndpoints(state.directEndpoints, 'mesh');
  expect(render()).toContain('当前 P2P 连接 EasyTier');
  expect(render()).not.toContain('WebRTC');
  expect(render()).toContain('192.168.1.4:45678 · TCP');
  expect(render()).toContain('[2001:db8:1234:5678:abcd:ef01:2345:6789]:65535 · TCP');
  for (const mode of ['relay', 'connecting', 'offline'] as const) {
    state.mode = mode;
    expect(render()).not.toContain('当前 P2P 连接');
    expect(render()).not.toMatch(/WebRTC|EasyTier/);
    expect(render()).not.toContain('192.168.1.4');
  }
  state.mode = 'direct'; state.directEndpoints = undefined;
  expect(render()).toContain('当前 P2P 连接 EasyTier');
  expect(render().match(/暂无法获取/g)).toHaveLength(2);
});

it('shows both transports before the checklist and clears stale addresses during recovery', () => {
  const attempts = new ConnectionAttempts();
  const state: ChatState = { ...initialChatState(), mode: 'direct', ready: true };
  const render = () => text(ChatConnectionHealth({ state, attempts,
    device: { online: true }, reconnect: vi.fn(), close: vi.fn() }));
  const first = { id: 1, transport: 'rtc', state: 'connected', rttMs: 12,
    endpoints: { local: { host: '192.168.1.4', port: 45678, protocol: 'udp' } } } as const;
  const second = { id: 2, transport: 'mesh', state: 'connected', rttMs: 31,
    endpoints: { local: { host: '192.168.1.4', port: 45679, protocol: 'tcp' } } } as const;
  attempts.setDirectPaths([first, second]);
  const overview = render();
  expect(overview).toContain('当前 P2P 连接 2/2');
  expect(overview).toContain('P2P 1 WebRTC 已连接 12 ms');
  expect(overview).toContain('P2P 2 EasyTier 已连接 31 ms');
  expect(overview.indexOf('P2P 2')).toBeLessThan(overview.indexOf('账号登录'));
  expect(overview).toContain('192.168.1.4:45679 · TCP');
  attempts.setDirectPaths([first, { ...second, state: 'retry' }]);
  expect(render()).toContain('当前 P2P 连接 1/2');
  expect(render()).toContain('P2P 2 EasyTier 正在重新连接');
  expect(render()).not.toContain('45679');
  expect(render()).not.toContain('31 ms');
  state.mode = 'relay';
  attempts.setDirectPaths([{ id: 1, state: 'retry', transport: 'both' },
    { id: 2, state: 'retry', transport: 'both' }]);
  expect(render()).toContain('当前 P2P 连接 0/2');
  expect(render()).toContain('P2P 1 WebRTC / EasyTier 正在重新连接');
  expect(render()).toContain('P2P 2 WebRTC / EasyTier 正在重新连接');
  expect(render()).not.toContain('192.168.1.4');
});

it('keeps routine progress hidden and renders uncertain delivery and failures', () => {
  const state: ChatState = { ...initialChatState(), ready: true, mode: 'relay',
    selected: { id: 'thread', cwd: '', preview: '', updatedAt: 0,
      turns: [{ id: 'old', status: 'completed', items: [] }] } };
  const turn = state.selected!.turns![0];
  for (const status of ['inProgress', 'completed', 'interrupted']) {
    turn.status = status;
    expect(ChatTaskStatus({ state })).toBeNull();
  }
  turn.status = 'completed';
  state.notificationError = true;
  expect(text(ChatTaskStatus({ state }))).toContain('部分提醒未能保存');
  expect(text(ChatTaskStatus({ state }))).not.toContain('结果待确认');
  state.deliveries = { thread: { requestId: 'send', threadId: 'thread', phase: 'unknown' } };
  const content = text(ChatTaskStatus({ state }));
  expect(content).not.toContain('发送结果待核实');
  expect(content).toContain('上次发送结果尚未确认，请查看聊天后决定是否重发。');
  expect(content).toContain('部分提醒未能保存');
  expect(content).not.toContain('结果待确认');
  state.deliveries = {};
  state.notificationError = false;
  turn.status = 'failed';
  expect(text(ChatTaskStatus({ state }))).toContain('任务未完成');
});

it('shows one actionable delivery error and keeps independent alerts visible', () => {
  const state: ChatState = { ...initialChatState(), selected: { id: 'thread', cwd: '', preview: '', updatedAt: 0 },
    deliveries: { thread: { requestId: 'send', threadId: 'thread', phase: 'unknown' } } };
  const error = 'client.errorsCodexGui.tooManyQueuedMessagesOrInvalidContentRemoveSomeAttachments';
  const message = '待发送消息过多或内容无效，请减少附件后重试。';
  expect(text(ChatTaskStatus({ state, error }))).toBe(message);
  state.notificationError = true;
  expect(text(ChatTaskStatus({ state, error }))).toContain('部分提醒未能保存');
  expect(text(ChatTaskStatus({ error }))).toBe(message);
});

it('prefers the confirmed public mapping over the phone VPN address in the current P2P connection', () => {
  const view = ChatConnectionHealth({ state: { ...initialChatState(), mode: 'direct', ready: true,
    directEndpoints: {
      local: { host: '172.19.0.1', port: 47894, protocol: 'udp' },
      localPublic: { host: '203.0.113.8', port: 42123, protocol: 'udp' },
      remote: { host: '198.51.100.8', port: 46184, protocol: 'udp' },
    } }, device: { online: true }, reconnect: vi.fn(), close: vi.fn() });
  const content = text(view);
  expect(content).toContain('本机公网 IP 和端口');
  expect(content).toContain('203.0.113.8:42123 · UDP');
  expect(content).not.toContain('172.19.0.1');
  expect(content).toContain('198.51.100.8:46184 · UDP');
});
