import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AndroidRequestHost, type RequestHandler } from './requestHost';
import { ACCESS_QUERY, successfulResult, type AndroidAccess, type DeviceApproval, type DeviceResult } from './protocol';

function fixture(initial: AndroidAccess = 'basic') {
  let mode = initial;
  let pending: DeviceApproval | undefined;
  const send = vi.fn();
  const execute = vi.fn<RequestHandler['execute']>(async () => successfulResult('ok'));
  const cancel = vi.fn();
  const hint = vi.fn();
  const host = new AndroidRequestHost({
    mode: async () => mode, confirm: request => { pending = request; }, send, execute, cancel,
    needsDebugging: hint, error: reason => reason,
  });
  const receive = async (command: string, commandId = 'one', options = {}) => {
    host.receive(JSON.stringify({ type: 'remote-command', commandId, request: { command, ...options } }));
    await Promise.resolve();
  };
  return { host, receive, pending: () => pending, setMode: (value: AndroidAccess) => { mode = value; },
    replies: () => send.mock.calls.map(([data]) => JSON.parse(data)), execute, cancel, hint };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it.each(['basic', 'adb', 'root'] as const)('reports %s without executing commands or asking for privileges', async mode => {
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

it('never retries a rejected Root request with ADB', async () => {
  const f = fixture('root');
  f.execute.mockRejectedValueOnce({ code: 'ROOT' });
  await f.receive('id');
  await f.host.decide(f.pending()!, true);
  expect(f.replies()[0].error).toBe('rootDenied');
  expect(f.execute).toHaveBeenCalledOnce();
});

it('does not retry privileged ADB as Root', async () => {
  const f = fixture('adb');
  f.execute.mockRejectedValueOnce({ code: 'ADB_ROOT' });
  await f.receive('pwd');
  await f.host.decide(f.pending()!, true);
  expect(f.replies()[0].error).toBe('adbRoot');
  expect(f.execute).toHaveBeenCalledOnce();
});
