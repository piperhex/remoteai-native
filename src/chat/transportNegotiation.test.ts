import { afterEach, expect, it, vi } from 'vitest';
import { MobileChatConnection } from './connection';
import { createMappingConnection } from '../../vendor/shared/port-mapping/connection';
import type { AuthSession } from '../types';
import { getChatPolicy, setChatConnectionMode } from '../../vendor/shared/remote-chat/policy';

const platform = vi.hoisted(() => ({ OS: 'ios', constants: { Model: 'Test phone' } }));
vi.mock('react-native', () => ({ Platform: platform, NativeModules: { ChatConnectivity: { call: vi.fn() } } }));
vi.mock('react-native-webrtc', () => ({ RTCPeerConnection: class {} }));
vi.mock('expo-crypto', () => ({ getRandomBytes: (length: number) => new Uint8Array(length).fill(7) }));
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(async () => null), setItemAsync: vi.fn(async () => {}) }));
vi.mock('../api/client', () => ({ refreshSession: vi.fn() }));
vi.mock('../api/sessionStore', () => ({ assertCurrentSession: vi.fn() }));

class Socket {
  static latest: Socket | undefined;
  static instances: Socket[] = [];
  onopen?: () => void;
  onclose?: (event: { code: number }) => void;
  send = vi.fn();
  close = vi.fn();
  constructor() { Socket.latest = this; Socket.instances.push(this); }
}
afterEach(() => {
  Socket.latest = undefined; Socket.instances = []; setChatConnectionMode('offline');
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

it.each(['android', 'ios'])('shares the %s chat transport with background port mapping until logout', async os => {
  platform.OS = os;
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  const session = { baseUrl: 'https://example.test', email: 'viewer@example.test',
    accessToken: 'first', refreshToken: 'test' };
  const deviceId = 'pc';
  const mapping = createMappingConnection(events => new MobileChatConnection({ session, deviceId, ...events }));
  const connect = (identity: AuthSession) => new MobileChatConnection({ session: identity, deviceId,
    mode: vi.fn(), ready: vi.fn(), event: vi.fn(), error: vi.fn() });
  const chat = connect(session);
  const nextLogin = connect({ ...session });
  try {
    mapping.start();
    session.accessToken = 'rotated';
    chat.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(Socket.instances).toHaveLength(1);
    Socket.latest!.onopen?.();
    expect(JSON.parse(Socket.latest!.send.mock.calls[0][0])).toMatchObject({ deviceId, accessToken: 'rotated' });
    mapping.stop();
    expect(Socket.latest!.close).not.toHaveBeenCalled();
    nextLogin.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(Socket.instances).toHaveLength(2);
    chat.stop();
    expect(Socket.instances[0].close).toHaveBeenCalledOnce();
    expect(Socket.instances[1].close).not.toHaveBeenCalled();
  } finally { mapping.stop(); chat.stop(); nextLogin.stop(); }
  expect(vi.getTimerCount()).toBe(0);
});

it.each(['android', 'ios'])('uses shared backoff and cancels retries in the %s connection adapter', async os => {
  platform.OS = os; vi.useFakeTimers(); vi.spyOn(Math, 'random').mockReturnValue(1);
  vi.stubGlobal('WebSocket', Socket);
  const session = { baseUrl: 'http://fixture', accessToken: 'test-only-token' } as AuthSession;
  const connection = new MobileChatConnection({ session, deviceId: 'pc',
    mode: vi.fn(), ready: vi.fn(), event: vi.fn(), error: vi.fn() });
  try {
    connection.start(); await vi.advanceTimersByTimeAsync(0);
    for (const delay of [1500, 3000, 6000]) {
      const count = Socket.instances.length;
      Socket.latest!.onopen?.(); Socket.latest!.onclose?.({ code: 1006 });
      await vi.advanceTimersByTimeAsync(delay - 1); expect(Socket.instances).toHaveLength(count);
      await vi.advanceTimersByTimeAsync(1); expect(Socket.instances).toHaveLength(count + 1);
    }
    Socket.latest!.onclose?.({ code: 1006 }); connection.stop();
    await vi.advanceTimersByTimeAsync(60_000); expect(Socket.instances).toHaveLength(4);
    expect(vi.getTimerCount()).toBe(0);
  } finally { connection.stop(); }
});

it.each(['android', 'ios'])('negotiates EasyTier without a separate TCP path in the authenticated %s handshake', async os => {
  platform.OS = os;
  vi.stubGlobal('WebSocket', Socket);
  const session = { baseUrl: 'https://example.test', accessToken: 'test-only-token' } as AuthSession;
  const connection = new MobileChatConnection({ session, deviceId: 'target-pc',
    mode: vi.fn(), ready: vi.fn(), event: vi.fn(), error: vi.fn() });
  try {
    setChatConnectionMode('direct');
    connection.start();
    expect(getChatPolicy().fileUploadMaxMb).toBe(Number.MAX_SAFE_INTEGER);
    await vi.waitFor(() => expect(Socket.latest?.onopen).toBeTypeOf('function'));
    const socket = Socket.latest!;
    socket.onopen?.();
    const auth = JSON.parse(socket.send.mock.calls[0][0]);
    expect(auth).not.toHaveProperty('tcpPunch');
    expect(auth).toMatchObject({
      deviceId: 'target-pc', nativeTraversal: true, transportVersion: 2,
      clientInfo: { platform: os === 'ios' ? 'iOS' : 'Android' },
    });
  } finally { connection.stop(); }
  expect(getChatPolicy().fileUploadMaxMb).toBe(Number.MAX_SAFE_INTEGER);
});
