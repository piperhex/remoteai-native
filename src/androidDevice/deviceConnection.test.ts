import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as bridge from './bridge';
import { registerDevice } from './deviceConnection';
import { ACCESS_QUERY, successfulResult } from './protocol';

const mocks = vi.hoisted(() => ({
  foreground: undefined as ((state: string) => void) | undefined,
  change: undefined as (() => void) | undefined,
  current: true,
  access: vi.fn(), execute: vi.fn(), info: vi.fn(), cancel: vi.fn(), keepRoot: vi.fn(),
  disconnect: vi.fn(async () => ({ mode: 'basic', port: 0, paired: false, pairing: false })),
  save: vi.fn(), refresh: vi.fn(),
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => '12345678-1234-4678-9234-123456789abc' }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: mocks.save }));
vi.mock('../api/adminSession', () => ({ refreshSession: mocks.refresh }));
vi.mock('../api/sessionStore', () => ({
  isCurrentSession: () => mocks.current,
  onSessionChange: (change: () => void) => { mocks.change = change; return () => { mocks.change = undefined; }; },
}));
vi.mock('react-native', () => ({
  NativeModules: { AndroidDevice: {
    status: mocks.access, execute: mocks.execute, info: mocks.info, cancel: mocks.cancel,
    setKeepRootOnPause: mocks.keepRoot, disconnect: mocks.disconnect,
  } },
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
  vi.spyOn(bridge, 'setPresence');
  mocks.access.mockResolvedValue({ mode: 'basic', port: 0, paired: false, pairing: false });
  vi.useFakeTimers();
  sockets.length = 0;
  mocks.current = true;
  vi.stubGlobal('WebSocket', TestSocket);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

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
  expect(bridge.setPresence).toHaveBeenLastCalledWith(hello.deviceId, true);
  socket.command(ACCESS_QUERY);
  await flush();
  expect(JSON.parse(socket.send.mock.calls[1][0]).data).toEqual(successfulResult('basic'));
  expect(mocks.info).not.toHaveBeenCalled();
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
  expect(mocks.info).not.toHaveBeenCalled();
  expect(mocks.execute).not.toHaveBeenCalled();
  mocks.current = false;
  mocks.change?.();
  expect(second.close).toHaveBeenCalled();
  expect(mocks.disconnect).toHaveBeenCalledOnce();
  expect(bridge.setPresence).toHaveBeenLastCalledWith('', false);
  expect(mocks.foreground).toBeUndefined();
  device.stop();
});

it('never registers an expired session or credentials over an insecure connection', async () => {
  const insecure = registerDevice({ ...session, baseUrl: 'http://example.test' }, prompts);
  await flush();
  expect(bridge.setPresence).toHaveBeenLastCalledWith('', false, false);
  insecure.stop();
  const cancelled = registerDevice(session, prompts);
  cancelled.stop();
  await flush();
  expect(sockets).toHaveLength(0);
});

it('keeps Root opt-in across background and network loss only for newly authenticated requests', async () => {
  mocks.access.mockResolvedValue({ mode: 'root', port: 0, paired: false, pairing: false });
  mocks.execute.mockResolvedValue(successfulResult('ok'));
  const device = registerDevice(session, prompts);
  await flush();
  const first = sockets[0];
  first.authenticate();
  bridge.setApprovalChoice(bridge.approvalPolicy()!, 'always');
  const grant = bridge.approvalPolicy();
  expect(mocks.keepRoot).toHaveBeenCalledExactlyOnceWith(true);
  mocks.execute.mockReturnValueOnce(new Promise(() => {}));
  first.command('pwd', 'cancel-on-pause');
  await flush();
  mocks.foreground?.('background');
  expect(mocks.cancel).toHaveBeenCalledExactlyOnceWith('cancel-on-pause');
  expect(bridge.approvalPolicy()).toBeUndefined();
  mocks.foreground?.('active');
  const resumed = sockets[1];
  resumed.command('pwd', 'before-auth');
  resumed.authenticate();
  expect(bridge.approvalPolicy()).toEqual(grant);
  expect(bridge.approvalPolicy()).not.toBe(grant);
  resumed.command('pwd', 'resumed');
  await flush();
  resumed.onclose?.({ code: 1006 });
  expect(bridge.approvalPolicy()).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1001);
  const reconnected = sockets[2];
  reconnected.authenticate();
  reconnected.command('pwd', 'reconnected');
  await flush();
  expect(mocks.execute.mock.calls.map(([id]) => id)).toEqual(['cancel-on-pause', 'resumed', 'reconnected']);
  expect(prompts.confirm).not.toHaveBeenCalled();
  mocks.current = false;
  mocks.change?.();
  expect(mocks.keepRoot).toHaveBeenLastCalledWith(false);
  expect(bridge.approvalPolicy()).toBeUndefined();
  expect(mocks.disconnect).toHaveBeenCalledOnce();
  device.stop();
});

it('keeps Root consent inactive through repeated incomplete handshakes', async () => {
  mocks.access.mockResolvedValue({ mode: 'root', port: 0, paired: false, pairing: false });
  mocks.execute.mockResolvedValue(successfulResult('ok'));
  const device = registerDevice(session, prompts);
  await flush();
  sockets[0].authenticate();
  bridge.setApprovalChoice(bridge.approvalPolicy()!, 'always');
  sockets[0].onclose?.({ code: 1006 });
  for (let attempt = 1; attempt <= 2; attempt++) {
    await vi.advanceTimersToNextTimerAsync();
    const retry = sockets[attempt];
    retry.onopen?.();
    retry.message({ type: 'authenticated', deviceId: 'another-device' });
    retry.command('pwd');
    await vi.advanceTimersToNextTimerAsync();
    expect(retry.close).toHaveBeenCalledOnce();
    expect(bridge.approvalPolicy()).toBeUndefined();
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(prompts.confirm).not.toHaveBeenCalled();
  }
  await vi.advanceTimersToNextTimerAsync();
  const restored = sockets[3];
  restored.authenticate();
  restored.command('pwd', 'after-retries');
  await flush();
  expect(mocks.execute).toHaveBeenCalledExactlyOnceWith('after-retries', expect.objectContaining({ mode: 'root' }));
  expect(mocks.keepRoot).toHaveBeenCalledExactlyOnceWith(true);
  device.stop();
});

it('keeps only the Root choice when a connection needs fresh credentials during a background pause', async () => {
  const signedIn = { ...session };
  mocks.access.mockResolvedValue({ mode: 'root', port: 0, paired: false, pairing: false });
  mocks.execute.mockReturnValueOnce(new Promise(() => {})).mockResolvedValue(successfulResult('ok'));
  mocks.refresh.mockImplementationOnce(async () => { signedIn.accessToken = 'renewed'; });
  const device = registerDevice(signedIn, prompts);
  await flush();
  const first = sockets[0];
  first.authenticate();
  bridge.setApprovalChoice(bridge.approvalPolicy()!, 'always');
  first.command('pwd', 'before-disconnect');
  await flush();
  first.onclose?.({ code: 4001 });
  mocks.foreground?.('background');
  await vi.advanceTimersByTimeAsync(20_000);
  expect(mocks.cancel).toHaveBeenCalledExactlyOnceWith('before-disconnect');
  expect(mocks.refresh).toHaveBeenCalledExactlyOnceWith(signedIn);
  expect(sockets).toHaveLength(1);
  expect(bridge.approvalPolicy()).toBeUndefined();
  mocks.foreground?.('active');
  const next = sockets[1];
  expect(next.authenticate().accessToken).toBe('renewed');
  expect(bridge.approvalPolicy()).toEqual({ mode: 'root', choice: 'always' });
  next.command('pwd', 'new-request');
  await flush();
  expect(mocks.execute.mock.calls.map(([id]) => id)).toEqual(['before-disconnect', 'new-request']);
  expect(prompts.confirm).not.toHaveBeenCalled();
  device.stop();
});
