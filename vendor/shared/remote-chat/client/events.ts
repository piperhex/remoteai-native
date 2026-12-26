import type { ChatState, GuiEvent, Item, Thread, Turn } from './types';
import { computerUseSetupState } from '../../conversation/computerUseSetup';
import { restoreTurnTiming } from '../../conversation/turnTiming';
import { acknowledgeMessage, MESSAGE_ACKNOWLEDGED } from '../../chat/acknowledgedMessages';
import { syncChatProcessing } from './processing';
import { recordRequestError, restoreRequestErrors } from '../../conversation/turnRequestErrors';
import { currentRunningTurn } from '../../chat/runningTurn';
import { insertHistoryTurn } from '../../chat/turnOrder';
import { mergeItemLifecycle } from '../../conversation/itemStatus';
import { TOOL_PREVIEW_CHARS } from '../../chat/historyBudget';
import { summarizeTool } from '../../conversation/toolDetails';
import { applySavedReview } from '../../conversation/savedReview';
import { clearConnectionRetry } from '../../conversation/connectionRetryHistory';

function mergeItems(previous: Item[], incoming: Item[]) {
  const items = [...previous];
  for (const item of incoming) {
    const index = items.findIndex((entry) => entry.id === item.id);
    if (index < 0 && item.type === 'userMessage' && !item.localEcho && items.some((entry) => entry.localEcho)) {
      const echo = items.findIndex((entry) => entry.localEcho);
      items[echo] = item;
    } else if (index < 0) items.push(item);
    else items[index] = mergeItemLifecycle(items[index], item);
  }
  return items;
}

export function updateThread(thread: Thread, event: GuiEvent): Thread {
  return reduceThread(thread, event, false);
}

function reduceThread(thread: Thread, event: GuiEvent, bounded: boolean): Thread {
  const { params, method } = event;
  if (method === 'turn/review/updated' && params.review) {
    return thread.turns ? { ...thread, turns: applySavedReview(thread.turns, params.review) } : thread;
  }
  if (method === 'thread/name/updated' && params.threadName !== undefined) {
    return { ...thread, name: params.threadName };
  }
  if (method === 'thread/tokenUsage/updated' && params.tokenUsage) {
    return { ...thread, tokenUsage: params.tokenUsage };
  }
  if (method === 'turn/connectionRetry/cleared') {
    return clearConnectionRetry(thread, thread.id, params);
  }
  const id = params.turnId ?? params.turn?.id
    ?? (method === 'error' ? currentRunningTurn(thread.turns ?? [])?.id : undefined);
  if (!id) return thread;
  const turns = [...(thread.turns ?? [])];
  const index = turns.findIndex((turn) => turn.id === id);
  // A delayed error for unloaded history must not create a new active turn at the end of the conversation.
  if (index < 0 && method === 'error') return thread;
  let turn: Turn = turns[index] ?? { id, status: 'inProgress', items: [] };
  // Receipts restore missing turns but must not overwrite newer lifecycle notifications.
  if (params.turn && (method !== MESSAGE_ACKNOWLEDGED || index < 0)) {
    turn = { ...turn, ...params.turn, items: mergeItems(turn.items, params.turn.items ?? []) };
  }
  if (method === MESSAGE_ACKNOWLEDGED) turn = acknowledgeMessage(turn, event);
  else if (params.item) turn = { ...turn, items: mergeItems(turn.items, [params.item]) };
  if (method === 'error') turn = recordRequestError(turn, params.error ?? { message: '' }, Boolean(params.willRetry));
  if (method === 'turn/diff/updated') turn = { ...turn, diff: params.diff };
  if (method === 'turn/plan/updated') turn = { ...turn, plan: params.plan, planExplanation: params.explanation };
  if (method.endsWith('Delta') || method.endsWith('/delta')) {
    turn = applyDelta(turn, event, bounded ? thread.id : undefined);
  }
  turn = restoreRequestErrors(restoreTurnTiming(turn, turns[index]), turns[index]);
  if (index < 0) {
    const next = params.beforeTurnId ? turns.findIndex(entry => entry.id === params.beforeTurnId) : -1;
    const last = params.afterTurnId ? turns.findIndex(entry => entry.id === params.afterTurnId) : -1;
    const fallback = last >= 0 ? last + 1 : turns.length;
    insertHistoryTurn(turns, turn, next >= 0 ? next : fallback);
  }
  else turns[index] = turn;
  return { ...thread, turns };
}

function applyDelta(turn: Turn, event: GuiEvent, threadId?: string): Turn {
  const { itemId, delta = '', summaryIndex = 0 } = event.params;
  if (!itemId) return turn;
  const old = turn.items.find((item) => item.id === itemId)
    ?? { id: itemId, type: event.method.includes('outputDelta') ? 'commandExecution' : 'agentMessage' };
  if (old.deferredBody) return turn;
  let item: Item;
  if (event.method.includes('outputDelta')) {
    if (old.detailsRef) return turn;
    const size = (old.aggregatedOutput?.length ?? 0) + delta.length;
    item = threadId && old.type === 'commandExecution' && size > TOOL_PREVIEW_CHARS
      ? summarizeTool(old, threadId, turn.id) : { ...old, aggregatedOutput: (old.aggregatedOutput ?? '') + delta };
  } else if (event.method.includes('/reasoning/')) {
    const summary = [...(old.summary ?? [])];
    summary[summaryIndex] = (summary[summaryIndex] ?? '') + delta;
    item = { ...old, type: 'reasoning', summary };
  } else item = { ...old, text: (old.text ?? '') + delta };
  // Replacing a full item with a reference must also release fields omitted by its summary.
  if (item.detailsRef && turn.items.includes(old)) {
    return { ...turn, items: turn.items.map(entry => entry === old ? item : entry) };
  }
  return { ...turn, items: mergeItems(turn.items, [item]) };
}

export function applyChatEvent(state: ChatState, event: GuiEvent): ChatState {
  if (!event || typeof event.method !== 'string' || !event.params) return state;
  if (event.method === 'computerUse/setup') return { ...state, ...computerUseSetupState(event.params) };
  return syncChatProcessing(reduceChatEvent(state, event), state, event);
}

function reduceChatEvent(state: ChatState, event: GuiEvent): ChatState {
  const { method, params } = event;
  if (method === 'chat/notifications/error') return { ...state, notificationError: true };
  if (event.id != null) return { ...state,
    approvals: [...state.approvals.filter((entry) => entry.id !== event.id), event] };
  if (method === 'serverRequest/resolved') return { ...state,
    approvals: state.approvals.filter((entry) => entry.id !== params.requestId) };
  if (method === 'codex/disconnected' || method === 'connection/closed') {
    return { ...state, ...computerUseSetupState(), ready: false, compacting: undefined, error: '电脑上的聊天已断开，正在重新连接…' };
  }
  const threadId = params.threadId ?? params.thread?.id;
  if (threadId && ['thread/goal/updated', 'thread/goal/cleared'].includes(method)) {
    return { ...state, goals: { ...state.goals, [threadId]: params.goal ?? null } };
  }
  let threads = state.threads;
  if (method === 'thread/name/updated' && threadId) {
    threads = threads.map((thread) => thread.id === threadId ? updateThread(thread, event) : thread);
  }
  if (method === 'thread/started' && params.thread) {
    threads = [params.thread, ...threads.filter((thread) => thread.id !== params.thread!.id)];
  }
  if (threadId && ['turn/started', 'turn/completed'].includes(method)) {
    threads = threads.map((thread) => thread.id === threadId
      ? { ...thread, status: { type: method === 'turn/started' ? 'active' : 'idle' } } : thread);
  }
  let selected = state.selected;
  if (selected && selected.id === threadId) selected = reduceThread(selected, event, true);
  const approvals = method === 'turn/completed'
    ? state.approvals.filter((entry) => entry.params.turnId !== params.turn?.id) : state.approvals;
  const compactFinished = method === 'turn/completed' || method === 'thread/compacted'
    || (method === 'error' && !params.willRetry);
  const compacting = state.compacting === threadId && compactFinished ? undefined : state.compacting;
  return { ...state, threads, selected, approvals, compacting };
}
