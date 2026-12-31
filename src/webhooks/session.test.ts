import { beforeEach, expect, it, vi } from 'vitest';
import { createWebhookBridge, parseMessage } from '../../vendor/shared/webhooks/native/bridge';
import { createDocumentClient } from '../../vendor/shared/webhooks/native/client';
import type { DocumentMessage } from '../../vendor/shared/webhooks/native/protocol';
import { createWebhookSession } from './session';

const request = vi.hoisted(() => vi.fn());
vi.mock('../api/adminSession', () => ({ authorizedRequest: request }));
const session = { baseUrl: 'https://inbox.example.org', email: 'device@example.org',
  accessToken: 'private-access', refreshToken: 'private-refresh' };
const deviceId = '00000000-0000-4000-8000-000000000001';
const id = '00000000-0000-4000-8000-000000000002';
const hookId = '00000000-0000-4000-8000-000000000003';
const entry = { id, hookId, deviceId, title: 'Review', message: 'Check the diff', source: 'Dot',
  createdAt: '2026-12-29T00:00:00Z', handled: false };
const response = (data: unknown) => new Response(JSON.stringify(data));

function connect(baseUrl = session.baseUrl) {
  const inbox = createWebhookSession({ ...session, baseUrl });
  const copy = vi.fn(async () => {});
  const compose = vi.fn(async () => {});
  const handle = createWebhookBridge(inbox.client, copy, compose);
  const packets: unknown[] = [];
  function send(message: DocumentMessage) {
    packets.push(message);
    const incoming = parseMessage(JSON.stringify(message));
    if (incoming?.type !== 'request') throw new Error('Invalid test message');
    void handle(incoming, true).then(reply => {
      packets.push(reply);
      document.receive(JSON.parse(JSON.stringify(reply)));
    });
  }
  const document = createDocumentClient(send);
  return { inbox, copy, compose, handle, document, packets };
}

beforeEach(() => { request.mockReset(); });

it('hands selected IDs to the native draft only, without forwarding content or changing inbox status', async () => {
  const { document, compose } = connect();
  const draft = { deviceId, cwd: '/project', threadId: 't1', entries: [{ id, handled: false }] };
  await document.compose(draft);
  expect(compose).toHaveBeenCalledWith(draft, undefined);
  await expect(document.compose({ ...draft, deviceId: '../device' })).rejects.toThrow();
  await expect(document.compose({ ...draft, entries: [] })).rejects.toThrow();
  await expect(document.compose({ ...draft, threadId: '../other' })).rejects.toThrow();
  expect(compose).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
});

it('waits for large selections while full messages are still arriving and times out a stalled bridge', async () => {
  vi.useFakeTimers();
  try {
    const bridge = createDocumentClient(() => {});
    const draft = { deviceId, cwd: '', entries: [{ id, handled: false }] };
    const complete = bridge.compose(draft);
    vi.advanceTimersByTime(60_000);
    bridge.receive({ type: 'progress', id: 1 });
    vi.advanceTimersByTime(60_000);
    bridge.receive({ type: 'reply', id: 1 });
    await expect(complete).resolves.toBeUndefined();
    const lost = bridge.compose(draft);
    bridge.receive({ type: 'progress', id: 2 });
    vi.advanceTimersByTime(91_000);
    await expect(lost).rejects.toThrow('client.webhooks.failed');
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it('shares pending counts with the host and excludes credentials and extra fields from snapshots', async () => {
  const { inbox, document, packets } = connect();
  request.mockResolvedValueOnce(response({ computers: [], hooks: [], messages: [entry], key: 'private-key' }));
  expect((await document.client.snapshot()).messages).toEqual([{ id, handled: false }]);
  expect(inbox.client.pending.snapshot()).toBe(1);
  expect(JSON.stringify(packets)).not.toMatch(/private-|accessToken|refreshToken/);
  expect(request).toHaveBeenCalledWith(session, '/api/v1/account/webhooks?inbox=index', expect.objectContaining({
    method: 'GET', cache: 'no-store', redirect: 'error', timeoutMs: 35_000,
  }));
  const changed = vi.fn();
  const stop = inbox.subscribe(changed);
  request.mockResolvedValueOnce(response({ pending: 4 }));
  inbox.notify('webhook-message');
  expect(changed).toHaveBeenCalledWith('webhook-message');
  await vi.waitFor(() => expect(inbox.client.pending.snapshot()).toBe(4));
  stop();
  request.mockResolvedValueOnce(response({ pending: 0 }));
  inbox.notify('webhook-changed');
  expect(changed).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(inbox.client.pending.snapshot()).toBe(0));
});

it('keeps bodies in the account host across WebView reloads and refreshes status independently', async () => {
  const { inbox, document, packets, copy, compose } = connect();
  const { message, handled, ...fields } = entry;
  const dashboard = (handled: boolean) => response({ computers: [], hooks: [], index: [{ id, handled }] });
  request.mockResolvedValueOnce(dashboard(false)).mockResolvedValueOnce(response({ headers: [fields] }))
    .mockResolvedValueOnce(response({ index: [{ id, handled }] })).mockResolvedValueOnce(response(entry))
    .mockResolvedValueOnce(dashboard(true));
  await document.client.snapshot();
  expect(await document.client.headers([id])).toEqual([fields]);
  expect(await document.client.search('Review')).toEqual([id]);
  expect(JSON.stringify(packets)).not.toContain(message);
  expect(await document.client.open(id)).toEqual(entry);
  const handle = createWebhookBridge(inbox.client, copy, compose);
  const next = createDocumentClient(call => {
    if (call.type === 'request') void handle(call, true).then(next.receive);
  });
  await next.client.snapshot();
  await next.client.headers([id]);
  expect(await next.client.open(id)).toMatchObject({ id, handled: true, message });
  expect(request.mock.calls.map(([, , init]) => init.body && JSON.parse(init.body))).toEqual([
    undefined, { action: 'inboxHeaders', ids: [id] }, { action: 'inboxIndex', search: 'Review' },
    { action: 'open', id }, undefined,
  ]);
});

it('only the signed-in host can request batch statuses and it never caches the result', async () => {
  const { inbox, document } = connect();
  const page = { computers: [], hooks: [], inboxStatuses: true, index: [{ id, handled: false }] };
  request.mockResolvedValueOnce(response(page))
    .mockResolvedValueOnce(response({ statuses: [{ id, handled: true }] }))
    .mockResolvedValueOnce(response({ statuses: [{ id, handled: null }] }));
  await document.client.snapshot();
  expect(document.client).not.toHaveProperty('statuses');
  expect(await inbox.client.statuses([id])).toEqual([{ id, handled: true }]);
  expect(await inbox.client.statuses([id])).toEqual([{ id, handled: null }]);
  expect(request.mock.calls.slice(1).map(([, path, init]) => [path, init.method, JSON.parse(init.body)]))
    .toEqual(Array(2).fill(['/api/v1/account/webhooks', 'POST', { action: 'inboxStatuses', ids: [id] }]));
});

it('uses the account API for creation, project search, copying and explicit forwarding', async () => {
  const { document, copy } = connect();
  const key = 'whk_' + 'x'.repeat(43);
  request.mockResolvedValueOnce(response({ id: hookId, key }));
  const issued = await document.client.create({ name: 'Review', deviceId: null });
  expect(issued.address).toBe(session.baseUrl + '/api/v1/webhooks/' + hookId);
  await document.copy(issued.key);
  expect(copy).toHaveBeenCalledWith(key);
  request.mockResolvedValueOnce(response({ projects: [{ name: 'App', cwd: '/app' }] }));
  await document.client.projects(deviceId, 'App');
  const target = { deviceId, cwd: '/app' };
  request.mockResolvedValueOnce(response({ ...target, conversations: [] }));
  await document.client.conversations(id, '', undefined, target);
  request.mockResolvedValueOnce(response({ deviceId, threadId: 'thread-1', status: 'sent' }));
  await document.client.forward({ ...target, id, message: 'Review the diff', threadId: 'thread-1' });
  expect(request.mock.calls.map(([, , init]) => JSON.parse(init.body))).toEqual([
    { action: 'createUnbound', name: 'Review' },
    { action: 'projects', deviceId, search: 'App' },
    { action: 'targetConversations', id, search: '', ...target },
    { action: 'forwardTo', id, message: 'Review the diff', threadId: 'thread-1', ...target },
  ]);
});

it('does not submit from a hidden WebView, execute arbitrary methods or repeat a mutation', async () => {
  const { handle } = connect();
  const action = { type: 'request', method: 'edit', id: 1, args: ['resolve', id] } as const;
  expect((await handle({ ...action, args: ['resolve', id] }, false)).error).toBeTruthy();
  request.mockResolvedValueOnce(response({ id }));
  const next = { ...action, id: 2, args: ['resolve', id] as ['resolve', string] };
  expect((await handle(next, true)).error).toBeUndefined();
  expect((await handle(next, true)).error).toBeTruthy();
  for (const [i, payload] of [{ method: 'fetch', args: ['https://bad.invalid'] },
    { method: 'edit', args: ['rotate', id] }, { method: 'open', args: ['../devices'] },
    { method: 'headers', args: [['bad']] }, { method: 'headers', args: [Array(51).fill(id)] },
    { method: 'statuses', args: [[id]] }, { method: 'inboxStatuses', args: [[id]] },
    { method: 'search', args: [{}] }, { method: 'search', args: ['x'.repeat(257)] },
    { method: 'setProject', args: [hookId, null] }, { method: 'setTarget', args: [hookId, { deviceId, cwd: {} }] },
    { method: 'create', args: [{ name: 'Test', deviceId, cwd: [] }] },
    { method: 'projects', args: [deviceId, 1] }, { method: 'conversations', args: [id, '', {}] },
    { method: 'forward', args: [{ id, message: 'Test', threadId: 1 }] }].entries()) {
    const call = parseMessage(JSON.stringify({ type: 'request', id: 3 + i, ...payload }));
    if (call?.type === 'request') expect((await handle(call, true)).error).toBeTruthy();
  }
  expect(request).toHaveBeenCalledTimes(1);
});

it('rejects invalid links and thread identifiers, insecure servers and unconfirmed sends', async () => {
  for (const url of ['javascript:alert(1)', 'file:///etc/config', 'https://user:pass@example.org']) {
    expect(parseMessage(JSON.stringify({ type: 'visit', url }))).toBeUndefined();
  }
  expect(parseMessage(JSON.stringify({ type: 'thread', deviceId, threadId: '../test' }))).toBeUndefined();
  expect(parseMessage(JSON.stringify({ type: 'thread', deviceId, threadId: 'thread-1' })))
    .toMatchObject({ deviceId, threadId: 'thread-1' });
  await expect(connect('http://inbox.example.org').document.client.snapshot())
    .rejects.toMatchObject({ key: 'client.webhooks.secure' });
  expect(request).not.toHaveBeenCalled();
  request.mockRejectedValueOnce(new Error('Connection lost'));
  await expect(connect().document.client.forward({ id, message: 'Review' }))
    .rejects.toMatchObject({ key: 'client.webhooks.unknown' });
  expect(request).toHaveBeenCalledTimes(1);
});
