import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AndroidRequestHost, type RequestHandler } from './requestHost';
import { ACCESS_QUERY, successfulResult, type AndroidAccess, type DeviceApproval, type DeviceResult } from './protocol';

function fixture(initial: AndroidAccess = 'basic') {
  let mode = initial;
  let pending: DeviceApproval | undefined;
  const send = vi.fn();
  const execute = vi.fn<RequestHandler['execute']>(async () => successfulResult('ok'));
  const cancel = vi.fn();
  const revoke = vi.fn();
  const hint = vi.fn();
  const foreground = vi.fn(() => true);
  const policy = vi.fn<RequestHandler['approvalPolicy']>(() => undefined);
  const readMode = vi.fn(async () => mode);
  const confirm = vi.fn<RequestHandler['confirm']>(request => { pending = request; });
  const host = new AndroidRequestHost({
    mode: readMode, approvalPolicy: policy, confirm, send, execute, cancel, foreground, revoke,
    needsDebugging: hint, error: reason => reason,
  });
  const receive = async (command: string, commandId = 'one', options = {}) => {
    host.receive(JSON.stringify({ type: 'remote-command', commandId, request: { command, ...options } }));
    await Promise.resolve();
  };
  return { host, receive, policy, confirm, foreground, readMode, revoke, pending: () => pending,
    setMode: (value: AndroidAccess) => { mode = value; },
    replies: () => send.mock.calls.map(([data]) => JSON.parse(data)), execute, cancel, hint };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it.each(['basic', 'adb', 'root'] as const)('reports %s without executing or requesting privileges', async mode => {
  const f = fixture(mode);
  await f.receive(ACCESS_QUERY);
  expect(f.pending()).toBeUndefined();
  expect(f.replies()).toEqual([{ type: 'remote-command-result', commandId: 'one', data: successfulResult(mode) }]);
  expect(f.execute).not.toHaveBeenCalled();
  expect(f.hint).not.toHaveBeenCalled();
});

it('offers wireless debugging for system commands and still requires approval for basic operations', async () => {
  const f = fixture();
  await f.receive('id', '1', { mode: 'root' });
  expect(f.replies()[0].error).toBe('required');
  expect(f.hint).toHaveBeenCalledOnce();
  await f.receive('remoteai device-info', '2');
  const approval = f.pending()!;
  expect(approval).toMatchObject({ action: 'info', mode: 'basic' });
  expect(f.execute).not.toHaveBeenCalled();
  await f.host.decide(approval, true);
  await f.receive('remoteai device-info', '2');
  expect(f.execute).toHaveBeenCalledExactlyOnceWith(approval);
  expect(f.replies()[1].data.stdout).toBe('ok');
  expect(f.pending()).toBeUndefined();
});

it('does not authorize a changed access mode, copied approval or replacement request', async () => {
  const f = fixture('adb');
  await f.receive('id');
  const old = f.pending()!;
  await f.host.decide({ ...old }, true);
  expect(f.pending()).toBe(old);
  f.setMode('root');
  await f.host.decide(old, true);
  expect(f.replies()[0].error).toBe('denied');
  await f.receive('id', 'two');
  await f.host.decide(old, true);
  expect(f.pending()?.mode).toBe('root');
  await f.host.decide(f.pending()!, false);
  expect(f.execute).not.toHaveBeenCalled();
  expect(f.replies()[1].error).toBe('denied');
});

it('bounds execution by the remaining request lifetime and approves once', async () => {
  const f = fixture('root');
  await f.receive('pwd', 'one', { cwd: '/data', timeoutSeconds: 60 });
  await f.receive('id', 'two');
  expect(f.replies()[0].error).toBe('busy');
  const approval = f.pending()!;
  await vi.advanceTimersByTimeAsync(25_000);
  await Promise.all([f.host.decide(approval, true), f.host.decide(approval, true)]);
  expect(f.execute).toHaveBeenCalledExactlyOnceWith({ ...approval, timeoutSeconds: 42 });
});

it('expires approval, respects cancellation and ignores results after disconnect', async () => {
  const f = fixture('adb');
  await f.receive('id');
  await vi.advanceTimersByTimeAsync(30_001);
  expect(f.pending()).toBeUndefined();
  expect(f.replies()[0].error).toBe('denied');
  await f.receive('id', 'second');
  f.host.receive(JSON.stringify({ type: 'remote-command-cancel', commandId: 'second' }));
  expect(f.pending()).toBeUndefined();
  let finish!: (value: DeviceResult) => void;
  f.execute.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await f.receive('id', 'third');
  const job = f.host.decide(f.pending()!, true);
  await Promise.resolve();
  f.host.stop();
  expect(f.cancel).toHaveBeenCalledWith('third');
  finish(successfulResult('private'));
  await job;
  await f.receive(ACCESS_QUERY, 'other');
  expect(f.replies()).toHaveLength(1);
});

it('does not dispatch expired work when the device wakes before suspended timers run', async () => {
  const f = fixture('root');
  f.policy.mockReturnValue({ mode: 'root', choice: 'always' });
  f.host.syncBackground('locked');
  await f.receive('pwd');
  vi.setSystemTime(Date.now() + 31_000);
  f.host.syncBackground('active');
  await vi.advanceTimersByTimeAsync(0);
  expect(f.replies()).toMatchObject([{ commandId: 'one', error: 'denied' }]);
  expect(f.execute).not.toHaveBeenCalled();
});

it.each(['locked', 'notifications', 'unavailable'] as const)(
  'cancels a held request if the service becomes %s during final validation',
  async state => {
    const f = fixture('root');
    f.policy.mockReturnValue({ mode: 'root', choice: 'always' });
    f.host.syncBackground('locked');
    await f.receive('pwd');
    let complete!: (value: AndroidAccess) => void;
    f.readMode.mockReturnValueOnce(new Promise(done => { complete = done; }));
    f.host.syncBackground('active');
    f.host.syncBackground('active');
    expect(f.readMode).toHaveBeenCalledOnce();
    f.host.syncBackground(state);
    complete('root');
    f.host.syncBackground('active');
    await vi.advanceTimersByTimeAsync(0);
    expect(f.execute).not.toHaveBeenCalled();
    expect(f.replies()).toMatchObject([{ commandId: 'one', error: 'interrupted' }]);
  },
);

it('cannot use an existing per-session approval or remote grant fields to wait for unlock', async () => {
  const f = fixture('root');
  f.policy.mockReturnValue({ mode: 'root', choice: 'session' });
  f.host.syncBackground('locked');
  await f.receive('pwd', 'one', { allowAll: true, approval: { mode: 'root', choice: 'always' } });
  f.policy.mockReturnValue({ mode: 'root', choice: 'always' });
  f.host.syncBackground('active');
  await vi.advanceTimersByTimeAsync(0);
  expect(f.execute).not.toHaveBeenCalled();
  expect(f.replies()).toMatchObject([{ commandId: 'one', error: 'denied' }]);
});

it('never retries a rejected Root request with ADB', async () => {
  const f = fixture('root');
  f.execute.mockRejectedValueOnce({ code: 'ROOT' });
  await f.receive('id');
  await f.host.decide(f.pending()!, true);
  expect(f.replies()[0].error).toBe('rootDenied');
  expect(f.revoke).toHaveBeenCalledOnce();
  expect(f.execute).toHaveBeenCalledOnce();
});

it('allows background Root shell and device details but never opens settings or a permission review', async () => {
  const f = fixture('root');
  f.foreground.mockReturnValue(false);
  for (const choice of ['ask', 'session', 'always'] as const) {
    f.policy.mockReturnValue({ mode: 'root', choice });
    await f.receive('pwd', choice);
    await vi.advanceTimersByTimeAsync(0);
  }
  await f.receive('remoteai device-info', 'info');
  await vi.advanceTimersByTimeAsync(0);
  await f.receive('remoteai open-settings', 'settings');
  f.foreground.mockReturnValueOnce(true);
  await f.receive('remoteai open-wifi', 'during-pause');
  await vi.advanceTimersByTimeAsync(0);
  expect(f.execute.mock.calls.map(([op]) => op.action)).toEqual(['shell', 'info']);
  expect(f.replies().map(result => result.error)).toEqual([
    'denied', 'denied', undefined, undefined, 'foregroundSettings', 'foregroundSettings',
  ]);
  expect(f.confirm).not.toHaveBeenCalled();
  expect(f.hint).not.toHaveBeenCalled();
});

it('dismisses an existing review on Home even if the socket remains connected', async () => {
  const f = fixture('root');
  await f.receive('pwd');
  const review = f.pending()!;
  f.policy.mockReturnValue({ mode: 'root', choice: 'always' });
  f.foreground.mockReturnValue(false);
  f.host.dismissReview();
  await f.host.decide(review, true);
  expect(f.replies()[0].error).toBe('denied');
  expect(f.pending()).toBeUndefined();
  expect(f.execute).not.toHaveBeenCalled();
});

it('does not retry privileged ADB as Root', async () => {
  const f = fixture('adb');
  f.execute.mockRejectedValueOnce({ code: 'ADB_ROOT' });
  await f.receive('pwd');
  await f.host.decide(f.pending()!, true);
  expect(f.replies()[0].error).toBe('adbRoot');
  expect(f.revoke).toHaveBeenCalledOnce();
  expect(f.execute).toHaveBeenCalledOnce();
});

it.each(['root', 'adb'] as const)('uses only local consent for subsequent %s requests', async mode => {
  const f = fixture(mode);
  await f.receive('pwd', 'first', { allowAll: true, approval: { mode, choice: 'always', allowAll: true } });
  const first = f.pending()!;
  expect(first).toMatchObject({ command: 'pwd', mode });
  f.policy.mockReturnValue({ mode, choice: 'session' });
  await vi.advanceTimersByTimeAsync(0);
  expect(f.execute).not.toHaveBeenCalled();
  await f.host.decide(first, false);
  f.confirm.mockClear();
  for (const [id, command] of [['second', 'id'], ['third', 'pwd'], ['third', 'pwd']]) {
    await f.receive(command, id);
    await vi.advanceTimersByTimeAsync(0);
  }
  expect(f.execute).toHaveBeenCalledTimes(2);
  expect(f.execute.mock.calls.map(([op]) => [op.mode, op.command])).toEqual([[mode, 'id'], [mode, 'pwd']]);
  expect(f.confirm).not.toHaveBeenCalled();
  expect(f.replies().map(result => result.commandId)).toEqual(['first', 'second', 'third']);
  f.policy.mockReturnValue({ mode, choice: 'ask' });
  await f.receive('pwd', 'fourth');
  expect(f.pending()?.id).toBe('fourth');
});

it('requires matching consent before the request arrives and throughout the access check', async () => {
  const f = fixture('adb');
  const start = f.receive('pwd', 'first');
  f.policy.mockReturnValue({ mode: 'adb', choice: 'session' });
  await start;
  await f.host.decide(f.pending()!, false);
  f.setMode('root');
  await f.receive('pwd', 'second');
  expect(f.pending()?.mode).toBe('root');
  await f.host.decide(f.pending()!, false);
  f.setMode('basic');
  await f.receive('remoteai device-info', 'third');
  expect(f.pending()?.mode).toBe('basic');
  await f.host.decide(f.pending()!, false);
  await f.receive('pwd', 'fourth');
  expect(f.replies().map(result => result.error)).toEqual(['denied', 'denied', 'denied', 'required']);
  expect(f.execute).not.toHaveBeenCalled();
});

it('rejects an automatic request if consent is revoked and granted again during final validation', async () => {
  const f = fixture('root');
  f.policy.mockReturnValue({ mode: 'root', choice: 'session' });
  let complete!: (mode: AndroidAccess) => void;
  f.readMode.mockResolvedValueOnce('root').mockReturnValueOnce(new Promise(done => { complete = done; }));
  await f.receive('id');
  expect(f.readMode).toHaveBeenCalledTimes(2);
  f.policy.mockReturnValue({ mode: 'root', choice: 'session' });
  complete('root');
  await vi.advanceTimersByTimeAsync(0);
  expect(f.execute).not.toHaveBeenCalled();
  expect(f.replies()[0].error).toBe('denied');
});

it('keeps single-flight, cancellation, validation and timeouts when all commands are allowed', async () => {
  const f = fixture('adb');
  f.policy.mockReturnValue({ mode: 'adb', choice: 'session' });
  await f.receive('id', 'invalid', { timeoutSeconds: 61 });
  let finish!: (result: DeviceResult) => void;
  f.execute.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await f.receive('pwd', 'slow', { timeoutSeconds: 5 });
  await vi.advanceTimersByTimeAsync(0);
  expect(f.execute).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ timeoutSeconds: 5, mode: 'adb' }));
  await f.receive('id', 'busy');
  f.host.receive(JSON.stringify({ type: 'remote-command-cancel', commandId: 'slow' }));
  expect(f.cancel).toHaveBeenCalledWith('slow');
  finish(successfulResult('discarded'));
  await vi.advanceTimersByTimeAsync(0);
  expect(f.replies().map(result => result.error)).toEqual(['invalidCommand', 'busy']);
});
