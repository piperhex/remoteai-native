import { expect, it, vi } from 'vitest';
import { chatRetryState, retryChat } from '../../vendor/shared/remote-chat/ChatRetryProvider';
import { initialChatState, type ChatState } from '../../vendor/shared/remote-chat/client/types';
import { CONTINUE_MESSAGE } from '../../vendor/shared/remote-chat/composerAction';
import type { SendInput } from '../../vendor/shared/remote-chat/client/types';
import { updateThread } from '../../vendor/shared/remote-chat/client/events';
import { taskIssue } from '../../vendor/shared/remote-chat/taskStatus';

const target = { threadId: 'thread', turnId: 'failed' };
const state = (): ChatState => ({ ...initialChatState(), ready: true, mode: 'relay',
  selected: { id: 'thread', cwd: '/project', preview: '', updatedAt: 1,
    turns: [{ id: 'failed', status: 'failed', items: [], error: { message: 'HTTP 502' } }] } });

it('continues the selected remote conversation with the current access mode', async () => {
  const current = state();
  current.settings.access = 'read-only';
  const controller = { snapshot: () => current, send: vi.fn().mockResolvedValue(true) };
  expect(await retryChat(controller, target)).toBe(true);
  expect(controller.send).toHaveBeenCalledWith({ text: CONTINUE_MESSAGE, access: 'read-only' }, expect.any(Function));
  current.selected = { ...current.selected!, id: 'another-thread' };
  expect(await retryChat(controller, target)).toBe(false);
  expect(controller.send).toHaveBeenCalledOnce();
});

it.each<Partial<ChatState>>([{ ready: false }, { sending: true }, { selectedArchived: true }, { settingsBusy: true },
  { compacting: 'thread' }, { queueBusy: true }, { workspaceBusy: true }, { threadActionBusy: 'thread' },
  { queue: { revision: 1, threads: { thread: [{ id: 'queued', text: 'next', imageCount: 0,
    attachmentCount: 0, busy: false }] } } }])('prevents a remote retry when unavailable: %j', async patch => {
  const current = { ...state(), ...patch };
  const controller = { snapshot: () => current, send: vi.fn().mockResolvedValue(true) };
  expect(chatRetryState(current).disabled).toBe(true);
  expect(await retryChat(controller, target)).toBe(false);
  expect(controller.send).not.toHaveBeenCalled();
});

it('associates the native retry with its exact enqueue receipt', async () => {
  const current = state();
  const controller = { snapshot: () => current,
    send: vi.fn(async (_input: SendInput, onQueued?: (id: string) => void) => {
      onQueued?.('retry-queued');
      return true;
    }) };
  expect(await retryChat(controller, target)).toEqual({ queueItemId: 'retry-queued' });
  expect(controller.send).toHaveBeenCalledOnce();
});

it('keeps connection retries on the host and restores the failure only after cancellation', async () => {
  const current = state();
  const retry = { errorId: 'error', retryAtMs: Date.now() + 7000, attempt: 4 };
  current.selected!.turns![0].connectionRetry = retry;
  const controller = { snapshot: () => current, send: vi.fn(), retryStream: vi.fn().mockResolvedValue(true) };
  const pending = chatRetryState(current).target!;
  expect(taskIssue(current)).toBeUndefined();
  expect(await retryChat(controller, target)).toBe(false);
  expect(await retryChat(controller, pending)).toBe(true);
  expect(controller.retryStream).toHaveBeenCalledWith('thread', 'failed', 'error');
  expect(await retryChat(controller, pending, true)).toBe(true);
  expect(controller.retryStream).toHaveBeenCalledWith('thread', 'failed', 'error', true);
  const clear = (errorId: string) => updateThread(current.selected!, {
    method: 'turn/connectionRetry/cleared', params: { ...target, errorId },
  });
  expect(clear('old')).toBe(current.selected);
  current.selected = clear('error');
  expect(taskIssue(current)?.label).toBe('client.chatReliability.taskUnfinished');
  expect(chatRetryState(current).target).toEqual(target);
  expect(await retryChat(controller, pending)).toBe(false);
  expect(await retryChat(controller, target, true)).toBe(false);
  expect(controller.send).not.toHaveBeenCalled();
});

it('releases only explicit cancellations shared by native and web, retaining queued failures', () => {
  const current = state();
  const message = { text: '继续', imageCount: 0, attachmentCount: 0, busy: false };
  current.queue = { revision: 2, cancelledIds: ['cancelled'], threads: { thread: [
    { ...message, id: 'failed-before-send', error: '发送失败' },
    { ...message, id: 'unconfirmed', error: '发送结果尚未确认' },
    { ...message, id: 'retry-in-progress', busy: true },
  ] } };
  expect(chatRetryState(current).releasedQueueItemIds).toEqual(['cancelled']);
});
