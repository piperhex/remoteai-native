import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { registerDevice } from './deviceConnection';
import { ACCESS_QUERY, successfulResult } from './protocol';

const mocks = vi.hoisted(() => ({
  foreground: undefined as ((state: string) => void) | undefined,
  change: undefined as (() => void) | undefined,
  current: true,
  access: vi.fn(async () => ({ mode: 'basic' })),
  execute: vi.fn(), cancel: vi.fn(), presence: vi.fn(), disconnect: vi.fn(async () => undefined),
  save: vi.fn(), refresh: vi.fn(),
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => '12345678-1234-4678-9234-123456789abc' }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: mocks.save }));
vi.mock('../api/adminSession', () => ({ refreshSession: mocks.refresh }));
vi.mock('../api/sessionStore', () => ({
  isCurrentSession: () => mocks.current,
  onSessionChange: (change: () => void) => { mocks.change = change; return () => { mocks.change = undefined; }; },
}));
vi.mock('./bridge', () => ({
  approvalPolicy: () => undefined,
  checkAccess: mocks.access, executeApproved: mocks.execute, setPresence: mocks.presence,
  cancelOperation: mocks.cancel, disconnect: mocks.disconnect,
}));
vi.mock('react-native', () => ({
  Platform: { OS: 'android', constants: { Model: 'Test Phone' } },
  AppState: { currentState: 'active', addEventListener: (_event: string, fn: (state: string) => void) => {
    mocks.foreground = fn;
    return { remove: () => { mocks.foreground = undefined; } };
  } },
}));

const sockets: TestSocket[] = [];
class TestSocket {
  send = vi.fn();
  close = vi.fn();
  onopen?: () => void;
  onclose?: (event: { code: number }) => void;
  onmessage?: (event: { data: string }) => void;
  constructor(readonly url: string) { sockets.push(this); }
  message(value: object) { this.onmessage?.({ data: JSON.stringify(value) }); }
  command(command: string, commandId = 'one') {
    this.message({ type: 'remote-command', commandId, request: { command } });
  }
  authenticate() {
    this.onopen?.();
    const registration = JSON.parse(this.send.mock.calls[0][0]);
    this.message({ type: 'authenticated', deviceId: registration.deviceId });
    return registration;
  }
}

const session = { baseUrl: 'https://host.test', email: 'user@example.test', accessToken: 'access', refreshToken: 'r' };
const prompts = { confirm: vi.fn(), needsDebugging: vi.fn() };
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  sockets.length = 0;
  mocks.current = true;
  vi.stubGlobal('WebSocket', TestSocket);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('requires the exact registration acknowledgement, then allows only access queries without consent', async () => {
  const device = registerDevice(session, prompts);
  await flush();
  const socket = sockets[0];
  expect(socket.url).toBe('wss://host.test/device-switch');
  socket.message({ type: 'authenticated', deviceId: 'another-phone' });
  socket.command(ACCESS_QUERY);
  socket.command('remoteai device-info');
  await flush();
  expect(socket.send).not.toHaveBeenCalled();
  expect(prompts.confirm).not.toHaveBeenCalled();
  const hello = socket.authenticate();
  expect(hello).toMatchObject({ type: 'authenticate', name: 'Test Phone', accessToken: 'access', platform: 'android' });
  expect(mocks.save).toHaveBeenCalledWith(expect.any(String), hello.deviceId);
  expect(mocks.presence).toHaveBeenLastCalledWith(hello.deviceId, true);
  socket.command(ACCESS_QUERY);
  await flush();
  expect(JSON.parse(socket.send.mock.calls[1][0]).data).toEqual(successfulResult('basic'));
  expect(mocks.execute).not.toHaveBeenCalled();
  device.stop();
});

it('drops an approval on background, reauthenticates and revokes access on sign-out', async () => {
  const device = registerDevice(session, prompts);
  await flush();
  const first = sockets[0];
  first.authenticate();
  first.command('remoteai device-info');
  await flush();
  const pending = prompts.confirm.mock.calls[0][0];
  expect(pending.action).toBe('info');
  mocks.foreground?.('background');
  expect(first.close).toHaveBeenCalled();
  expect(prompts.confirm).toHaveBeenLastCalledWith();
  mocks.foreground?.('active');
  const second = sockets[1];
  second.authenticate();
  second.command('remoteai device-info');
  await flush();
  await device.decide(pending, true);
  expect(mocks.execute).not.toHaveBeenCalled();
  mocks.current = false;
  mocks.change?.();
  expect(second.close).toHaveBeenCalled();
  expect(mocks.disconnect).toHaveBeenCalledOnce();
  expect(mocks.presence).toHaveBeenLastCalledWith('', false);
  expect(mocks.foreground).toBeUndefined();
  device.stop();
});

it('never registers an expired session or credentials over an insecure connection', async () => {
  const insecure = registerDevice({ ...session, baseUrl: 'http://example.test' }, prompts);
  await flush();
  expect(mocks.presence).toHaveBeenLastCalledWith('', false, false);
  insecure.stop();
  const cancelled = registerDevice(session, prompts);
  cancelled.stop();
  await flush();
  expect(sockets).toHaveLength(0);
});
