import { getChatPolicy } from './policy';
import type { Thread } from './client/types';
import type { HistoryDelta } from './historySync';
import { groupTurnItems } from '../chat/turnGroups';
import { hasVisibleProcessContent } from '../chat/processContent';
import { summarizeProcesses } from '../conversation/processDetails';
import { preserveRetryRecovery } from '../conversation/turnRequestErrors';

export const HISTORY_PAGE_SIZE = 10;
export interface HistoryCursor { turnId: string; itemId: string }
export interface HistoryWindow {
  start?: HistoryCursor;
  older?: boolean;
  /** Continue from an overlapping item, keeping the start when the response must be bounded. */
  newer?: boolean;
  deferProcesses?: boolean;
  bounded?: boolean;
}
export interface HistoryPage { start?: HistoryCursor; hasMore: boolean; hasNewer?: boolean; trimmedOlder?: boolean }
export type PagedHistoryDelta = HistoryDelta & { page: HistoryPage };

export function hasHistoryCursor(thread: Thread, cursor: HistoryCursor) {
  return thread.turns?.find(turn => turn.id === cursor.turnId)?.items.some(item => item.id === cursor.itemId);
}

/** The disk page and the wire budget can each omit earlier items. Only the wire budget trims the live tail. */
export function historyResponsePage(sent: HistoryPage, window: HistoryWindow, cut: boolean, hasEarlier: boolean) {
  const keepStart = window.older || window.newer;
  const hasMore = Boolean(sent.start && (hasEarlier || sent.hasMore || (cut && !keepStart)));
  return { ...sent, hasMore, ...(cut && (keepStart ? { hasNewer: true } : { trimmedOlder: true })) };
}

/** Do not page past readable text just because the other items fold into a single activity row. */
export function hasHistoryMessages(turns: Thread['turns']) {
  return Boolean(turns?.some(turn => turn.items.some(item => hasVisibleProcessContent(item)
    && ['userMessage', 'agentMessage', 'modelChange', 'reasoning'].includes(item.type))));
}

/** An empty lifecycle turn can follow the last paged item. The renderer may also fold many items into one row. */
export function historyEndId(turns: Thread['turns']) {
  if (!turns) return;
  for (let index = turns.length - 1; index >= 0; index--) {
    const turn = turns[index];
    const item = turn.items.at(-1);
    if (item) return JSON.stringify([turn.id, item.id]);
  }
}

function validCursor(value: unknown): value is HistoryCursor {
  if (!value || typeof value !== 'object') return false;
  const cursor = value as Partial<HistoryCursor>;
  return [cursor.turnId, cursor.itemId].every((id) => typeof id === 'string' && id.length > 0 && id.length <= 256);
}

export function parseHistoryWindow(value: unknown): HistoryWindow {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object') throw new Error('聊天记录已更新，请重新打开聊天。');
  const window = value as HistoryWindow;
  if ((window.start !== undefined && !validCursor(window.start))
    || (window.newer !== undefined && typeof window.newer !== 'boolean')
    || (window.newer && (!window.start || window.older))
    || (window.bounded !== undefined && typeof window.bounded !== 'boolean')
    || (window.deferProcesses !== undefined && typeof window.deferProcesses !== 'boolean')
    || (window.older !== undefined && typeof window.older !== 'boolean')) {
    throw new Error('聊天记录已更新，请重新打开聊天。');
  }
  return window;
}

/** The cursor names an item, so new replies cannot shift the older-message boundary. */
export function sliceHistory(thread: Thread, window: HistoryWindow = {}): { thread: Thread; page: HistoryPage } {
  if (window.deferProcesses) thread = summarizeProcesses(thread);
  const turns = thread.turns ?? [];
  // A single running process group can exceed the entire wire budget. Resume inside it by item ID.
  const pages = turns.map(turn => window.deferProcesses && !window.newer
    ? groupTurnItems(turn.items).map(group => group.items) : turn.items.map(item => [item]));
  let count = 0;
  let anchor = -1;
  for (const [position, turn] of turns.entries()) {
    const index = turn.id === window.start?.turnId
      ? pages[position].findIndex(group => group.some(item => item.id === window.start?.itemId)) : -1;
    if (index >= 0) anchor = count + index;
    count += pages[position].length;
  }
  const pageSize = getChatPolicy().historyPageSize;
  const start = anchor < 0 ? Math.max(0, count - pageSize)
    : Math.max(0, anchor - (window.older ? pageSize : 0));
  let offset = 0;
  const selected = turns.flatMap((turn, index) => {
    const from = Math.max(0, start - offset);
    offset += pages[index].length;
    // Trailing empty turns still carry processing, completion and read-receipt state.
    return offset > start || (offset === count && turn.items.length === 0)
      ? [{ ...(from ? { ...preserveRetryRecovery(turn), historyStartsMidTurn: true } : turn), items: pages[index].slice(from).flat() }] : [];
  });
  const first = selected.find((turn) => turn.items.length > 0);
  return { thread: { ...thread, turns: selected }, page: { hasMore: start > 0,
    start: first ? { turnId: first.id, itemId: first.items[0].id } : undefined } };
}
