import { expect, it, vi } from 'vitest';
import { HistoryReader } from '../../vendor/shared/remote-chat/client/historyReader';
import { ChatController } from '../../vendor/shared/remote-chat/client/controller';
import type { ConnectionEvents } from '../../vendor/shared/remote-chat/client/connection';
import { CONNECTION_ERRORS, UNSUPPORTED_OPERATION } from '../../vendor/shared/remote-chat/connectionErrors';
import { historyDelta } from '../../vendor/shared/remote-chat/historySync';
import type { PagedHistoryDelta } from '../../vendor/shared/remote-chat/historyPage';
import { pagedHistoryDelta } from '../../vendor/shared/remote-chat/testing/history';
import { basicChatHandshake } from '../../vendor/shared/remote-chat/testing/handshake';
import type { Thread } from './types';

const thread: Thread = { id: 'chat', cwd: '', preview: '', updatedAt: 1,
  turns: [{ id: 'turn', status: 'completed', items: Array.from({ length: 35 }, (_, index) => ({
    id: `item-${index}`, type: 'agentMessage', text: `历史 ${index}`,
  })) }, { id: 'done', status: 'completed', items: [] }] };
const selected = { ...thread, turns: [] };

it('keeps the host page, cursor and empty completed turn used for read receipts', async () => {
  const reader = new HistoryReader(async ({ known, window }) => pagedHistoryDelta(thread, known, window));
  const first = await reader.read(selected, {});
  expect(first.thread.turns?.[0].items).toHaveLength(10);
  expect(first.thread.turns?.at(-1)).toEqual(thread.turns?.at(-1));
  expect(first.page).toMatchObject({ hasMore: true, start: { turnId: 'turn', itemId: 'item-25' } });
  const next = await reader.read(first.thread, { start: first.page.start, older: true });
  expect(next.thread.turns?.[0].items).toHaveLength(20);
});

it('propagates request errors and rejects a missing page without requesting the full history', async () => {
  for (const message of ['没有权限', '请求超时', UNSUPPORTED_OPERATION]) {
    const request = vi.fn().mockRejectedValue(new Error(message));
    await expect(new HistoryReader(request).read(selected, {})).rejects.toThrow(message);
    expect(request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ operation: 'syncHistory' }));
  }
  const request = vi.fn().mockResolvedValue(historyDelta(thread));
  await expect(new HistoryReader(request).read(selected, {})).rejects.toThrow(CONNECTION_ERRORS.invalid);
  expect(request).toHaveBeenCalledTimes(1);
});

it('discards a successful history response after the connection changes', async () => {
  const request = vi.fn(async () => pagedHistoryDelta(thread));
  const reader = new HistoryReader(request);
  const pending = reader.read(selected, {});
  reader.reset();
  await expect(pending).rejects.toThrow('聊天连接已更新');
  expect(request).toHaveBeenCalledTimes(1);
});

it('preserves live replies received while the selected page is in flight', async () => {
  let events!: ConnectionEvents;
  let finish!: (response: PagedHistoryDelta) => void;
  const request = async (method: string, body?: { operation: string }) => {
    if (method === 'connect') return basicChatHandshake;
    if (body?.operation === 'queueRead') return { revision: 0, threads: {} };
    if (body?.operation === 'syncHistory') return new Promise<PagedHistoryDelta>(resolve => { finish = resolve; });
    return { data: [], nextCursor: null };
  };
  const controller = new ChatController(handlers => {
    events = handlers;
    return { start() { handlers.mode('relay'); handlers.ready(); }, stop() {},
      request: <T>(method: string, body?: { operation: string }) => request(method, body) as Promise<T> };
  });
  controller.start();
  try {
    await vi.waitFor(() => expect(controller.snapshot().ready).toBe(true));
    const pending = controller.select(selected);
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    events.event({ method: 'item/agentMessage/delta', params: {
      threadId: thread.id, turnId: 'live', itemId: 'live-item', delta: '实时回复',
    } });
    finish(pagedHistoryDelta(thread));
    await pending;
    expect(controller.snapshot().error).toBe('');
    expect(controller.snapshot().selected?.turns?.at(-1)?.items[0].text).toBe('实时回复');
  } finally { controller.stop(); }
});
