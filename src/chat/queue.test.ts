import { expect, it, vi } from 'vitest';
import { ChatController } from '../../vendor/shared/remote-chat/client/controller';
import type { ConnectionEvents } from '../../vendor/shared/remote-chat/client/connection';
import { QueueConnection } from '../../vendor/shared/remote-chat/client/queueConnection';
import { UNSUPPORTED_OPERATION } from '../../vendor/shared/remote-chat/connectionErrors';
import { QUEUE_EVENT, type QueueSnapshot } from '../../vendor/shared/remote-chat/queue';
import { queueProps } from '../../vendor/shared/remote-chat/client/queueProps';
import { initialChatState } from '../../vendor/shared/remote-chat/client/types';
import { pagedHistoryDelta } from '../../vendor/shared/remote-chat/testing/history';
import { basicChatHandshake } from '../../vendor/shared/remote-chat/testing/handshake';

it('propagates queue errors without retrying the message as a direct send', async () => {
  const request = vi.fn().mockRejectedValueOnce(new Error(UNSUPPORTED_OPERATION))
    .mockRejectedValueOnce(new Error('Connection lost'));
  const queue = new QueueConnection(request);
  await expect(queue.read()).rejects.toThrow(UNSUPPORTED_OPERATION);
  const thread = { id: 'chat', cwd: '/project', preview: '', updatedAt: 1, turns: [] };
  const input = { text: '$review', images: ['data:image/jpeg;base64,aW1hZ2U='],
    skills: [{ name: 'review', path: '/skills/review/SKILL.md' }], access: 'workspace-write' as const };
  await expect(queue.enqueue(thread, input)).rejects.toThrow('Connection lost');
  expect(request.mock.calls).toEqual([
    [{ operation: 'queueRead' }], [{ operation: 'queueEnqueue', threadId: thread.id, ...input }],
  ]);
});

it.each(['completed', 'inProgress'])('matches native and web queue controls to the latest turn (%s)', status => {
  const controller = new ChatController(() => ({ request: vi.fn(), start() {}, stop() {} }));
  const state = { ...initialChatState(), ready: true, selected: {
    id: 'chat', cwd: '', preview: '', updatedAt: 1,
    turns: [{ id: 'abandoned', status: 'inProgress', items: [] }, { id: 'latest', status, items: [] }],
  } };
  const props = queueProps(state, controller);
  expect(props.running).toBe(status === 'inProgress');
  expect(props.disabled).toBe(false);
  controller.stop();
});

it('uses PC snapshots for reconnects, ignores old responses and prevents duplicate queue actions', async () => {
  let events!: ConnectionEvents;
  const thread = { id: 'chat', cwd: '', preview: '', updatedAt: 1, turns: [] };
  const first: QueueSnapshot = { revision: 2, threads: { chat: [
    { id: 'queued', text: 'next', imageCount: 0, attachmentCount: 0, busy: false },
  ] } };
  const request = vi.fn(async (method: string, body?: { operation?: string }): Promise<unknown> => {
    if (method === 'connect') return basicChatHandshake;
    if (body?.operation === 'queueRead') return first;
    if (body?.operation === 'syncHistory') return pagedHistoryDelta(thread);
    return { data: [], nextCursor: null };
  });
  const controller = new ChatController((callbacks) => {
    events = callbacks;
    return { request: <T>(method: string, body?: { operation?: string }) => request(method, body) as Promise<T>,
      start: () => { events.mode('relay'); events.ready(); }, stop() {} };
  });
  controller.start();
  await vi.waitFor(() => expect(controller.snapshot().ready).toBe(true));
  expect(controller.snapshot().queue).toEqual(first);
  await controller.select(thread);
  let finish!: (value: unknown) => void;
  request.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const sending = controller.queueAction('queueSendNow', 'queued');
  await controller.queueAction('queueSendNow', 'queued');
  const newer = { revision: 4, threads: {} };
  events.event({ method: QUEUE_EVENT, params: newer });
  finish(first);
  await sending;
  expect(controller.snapshot().queue).toEqual(newer);
  expect(request.mock.calls.filter(([, body]) => body?.operation === 'queueSendNow')).toHaveLength(1);
  events.mode('offline'); events.mode('relay'); events.ready();
  await vi.waitFor(() => expect(controller.snapshot().ready).toBe(true));
  expect(controller.snapshot().queue).toEqual(first);
  controller.stop();
});
