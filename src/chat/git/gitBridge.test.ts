import { expect, it, vi } from 'vitest';
import type { GitClient } from '../../../vendor/shared/remote-chat/gitTypes';
import { createAsyncGitFixture } from '../../../vendor/shared/remote-chat/testing/gitFixture';
import { createGitBridge } from '../../../vendor/shared/git/native/bridge';
import { createDocumentClient } from '../../../vendor/shared/git/native/client';
import {
  parseDocumentMessage, type Call, type DeviceActions,
} from '../../../vendor/shared/git/native/protocol';

const active = { active: true, connected: true };
const root = '/project';

it('persists only the known boolean log switches sent by the isolated document', () => {
  const message = parseDocumentMessage(JSON.stringify({
    type: 'logOptions', options: { longEdges: true, hashColumn: false, refsLeft: 'yes', path: 'private' },
  }));
  expect(message).toMatchObject({ type: 'logOptions', options: {
    longEdges: true, hashColumn: false, refsLeft: false,
  } });
  expect(message).not.toHaveProperty('options.path');
  expect(parseDocumentMessage('{"type":"logOptions","options":42}')).toBeUndefined();
});

function fixture() {
  const client: GitClient = createAsyncGitFixture();
  const device: DeviceActions = {
    copy: vi.fn(async () => {}), downloadPatch: vi.fn(async () => {}),
    savePatch: vi.fn(async () => {}), loadPatch: vi.fn(async () => 'diff --git a/file b/file'),
  };
  const handle = createGitBridge(client, root, device);
  const post = (raw: string) => {
    const call = parseDocumentMessage(raw);
    if (call?.type === 'request') void handle(call, active).then(reply => document.receive(reply));
    if (call?.type === 'watch' || call?.type === 'unwatch') handle.observe(call, active, document.receive);
  };
  const document = createDocumentClient(post);
  return { client, device, handle, document };
}

it('relays only authorized read subscriptions and stops after closing a native Git view', () => {
  const { client, handle, document } = fixture();
  const remove = vi.fn();
  const received = vi.fn();
  const unavailable = vi.fn();
  const watched: Record<string, unknown>[] = [];
  let send!: (data: unknown) => void;
  client.watch = (input, receive) => {
    watched.push(input);
    send = receive as (data: unknown) => void;
    return remove;
  };
  client.checks = { snapshot: vi.fn(), run: vi.fn(), watch: client.watch };
  const stop = document.client.watch!({ operation: 'guiGitChanges', cwd: root, unsafe: true }, received, unavailable);
  send('first');
  send('second');
  stop();
  send('late');
  expect(received.mock.calls).toEqual([['first'], ['second']]);
  expect(remove).toHaveBeenCalledOnce();
  const checks = { operation: 'guiGitWorkflowV1', cwd: root, tool: 'checks', request: { action: 'snapshot' } };
  for (const input of [
    { operation: 'guiGitChanges', cwd: '/other' }, { operation: 'guiGitCommit', cwd: root },
    { operation: 'guiGitSettings', autoMessage: true }, { operation: 'guiGitHistory', cwd: root, skip: 2 },
    { ...checks, request: { action: 'run' } },
  ]) document.client.watch!(input, received, unavailable);
  expect(unavailable).toHaveBeenCalledTimes(5);
  document.checks.watch!(checks, received, unavailable);
  expect(watched).toEqual([{ operation: 'guiGitChanges', cwd: root }, checks]);
  handle.close();
  send('stale');
  expect(remove).toHaveBeenCalledTimes(2);
  expect(received).toHaveBeenCalledTimes(2);
});

it('only permits the project and roots explicitly discovered by the connected host', async () => {
  const { client, document } = fixture();
  const repo = await client.repository(root);
  const changes = vi.spyOn(client, 'changes');
  client.repository = vi.fn(async () => ({ ...repo, repositories: [
    { root, path: '', available: true },
    { root: '/project/sub', path: 'sub', available: true },
    { root: '/project/missing', path: 'missing', available: false },
  ] }));
  await expect(document.client.changes('/project/sub')).rejects.toThrow();
  await document.client.repository(root, true);
  await document.client.changes('/project/sub');
  await expect(document.client.changes('/project/missing')).rejects.toThrow();
  await expect(document.client.changes('/other')).rejects.toThrow();
  await expect(document.client.repository('/other', true)).rejects.toThrow();
  expect(changes).toHaveBeenCalledExactlyOnceWith('/project/sub');
});

it('allows an opened worktree only after the project reported it, and rejects prunable entries', async () => {
  const { client, document } = fixture();
  const tree = {
    path: '/tree', branch: 'review', head: 'a'.repeat(40), current: false, primary: false,
    locked: false, prunable: false, dirty: false,
  };
  client.workspace = async () => ({ kind: 'trees', trees: [tree, { ...tree, path: '/lost', prunable: true }] });
  await expect(document.client.repository('/tree', true)).rejects.toThrow();
  await document.client.workspace!(root, { action: 'trees' });
  await expect(document.client.repository('/tree', true)).resolves.toBeTruthy();
  await expect(document.client.repository('/lost', true)).rejects.toThrow();
});

it('keeps mutation calls scoped, rejects replays and never dispatches hidden or offline requests', async () => {
  const { client, handle } = fixture();
  client.staging = vi.fn(async () => ({ kind: 'done' as const }));
  const call: Call = { type: 'request', id: 1, method: 'staging', args: [root, {
    action: 'stage', head: null, files: [{ path: 'demo.ts', version: 'before' }],
  }] };
  await expect(handle(call, active)).resolves.toMatchObject({ data: { kind: 'done' } });
  await expect(handle(call, active)).resolves.toHaveProperty('error');
  await expect(handle({ ...call, id: 2 }, { ...active, active: false })).resolves.toHaveProperty('error');
  await expect(handle({ ...call, id: 3 }, { ...active, connected: false })).resolves.toHaveProperty('error');
  expect(client.staging).toHaveBeenCalledTimes(1);
  const commit = vi.spyOn(client, 'commit');
  const reply = await handle({ type: 'request', id: 4, method: 'commit', args: [{
    cwd: '/outside', head: null, message: 'test', files: [{ path: 'demo.ts', version: '1' }],
  }] }, active);
  expect(reply.error).toBeTruthy();
  expect(commit).not.toHaveBeenCalled();
});

it('preserves settings reads, selected patch downloads and scoped check actions', async () => {
  const { client, device, document } = fixture();
  const hash = 'a'.repeat(40);
  client.checks = { snapshot: vi.fn(), run: vi.fn() };
  expect(await document.client.settings()).toEqual({ autoMessage: false, revision: 0 });
  expect(await document.client.settings(true)).toEqual({ autoMessage: true, revision: 1 });
  await document.device.copy('selected changes');
  expect(device.copy).toHaveBeenCalledWith('selected changes');
  await document.device.savePatch('patch');
  expect(device.savePatch).toHaveBeenCalledWith('patch');
  expect(await document.device.loadPatch()).toContain('diff --git');
  await document.device.downloadPatch(root, hash);
  await expect(document.device.downloadPatch('/other', hash)).rejects.toThrow();
  await expect(document.device.downloadPatch(root, 'main')).rejects.toThrow();
  expect(device.downloadPatch).toHaveBeenCalledExactlyOnceWith(root, hash);
  await document.checks.run(root, 'test', 'rev1');
  expect(client.checks.run).toHaveBeenCalledExactlyOnceWith(root, 'test', 'rev1');
});

it('rejects invalid envelopes and methods outside the Git allowlist', async () => {
  for (const raw of ['{', 'null', '{}', '{"type":"request","id":0,"args":[],"method":"sync"}',
    '{"type":"request","id":2,"args":[]}', '{"type":"send","id":1}']) {
    expect(parseDocumentMessage(raw)).toBeUndefined();
  }
  const { handle } = fixture();
  const unknown = parseDocumentMessage(JSON.stringify({ type: 'request', id: 7, method: 'constructor', args: [root] }));
  if (unknown?.type === 'request') expect((await handle(unknown, active)).error).toBeTruthy();
});
