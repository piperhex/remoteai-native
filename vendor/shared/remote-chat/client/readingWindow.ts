import { HISTORY_CONTENT_CHARS, HISTORY_ENTRY_LIMIT, historyChars } from '../../chat/historyBudget';
import { groupConsecutiveActivities } from '../../conversation/activityGroups';
import type { HistoryPage } from '../historyPage';
import { residentHistory, residentPage } from './residentHistory';
import type { Thread, Turn } from './types';

export interface ReadingWindow {
  thread: Thread;
  page: HistoryPage;
  /** Only for rendering. Never send a combined window as a sync manifest. */
  display?: Thread;
}

const displayBudget = { entries: 2 * HISTORY_ENTRY_LIMIT, chars: HISTORY_CONTENT_CHARS };

/** Old hosts omit the truncated-end flag. Check every turn and item in the common suffix/prefix. */
function foldedOverlap(suffix: Turn[], right: Turn[], offset: number) {
  if (suffix.length > right.length) return false;
  let folded = false;
  for (const [index, turn] of suffix.entries()) {
    const next = right[index];
    if (turn.id !== next.id) return false;
    const items = index === 0 ? turn.items.slice(offset) : turn.items;
    if (index < suffix.length - 1 && items.length !== next.items.length) return false;
    if (items.some((item, i) => item.id !== next.items[i]?.id)) return false;
    if (index === right.length - 1 && items.length === next.items.length) return false;
    folded ||= groupConsecutiveActivities(items).some(row => row.items.length > 1);
  }
  return folded;
}

function joinTurns(left: Turn[], right: Turn[]) {
  const index = left.findIndex(turn => turn.id === right[0].id);
  if (index < 0) return;
  const first = left[index];
  const offset = first.items.findIndex(item => item.id === right[0].items[0]?.id);
  if (offset < 0 || (!index && !offset) || (offset > 0 && !right[0].historyStartsMidTurn)) return;
  if (!foldedOverlap(left.slice(index), right, offset)) return;
  const prefix = left.slice(0, index);
  if (!offset) return [...prefix, ...right];
  const items = [...first.items.slice(0, offset), ...right[0].items];
  const joined = { ...right[0], historyStartsMidTurn: first.historyStartsMidTurn, items };
  return [...prefix, joined, ...right.slice(1)];
}

/** Leave a full page of common rows on screen even when hundreds of tools fold into a few lines.
 * The display can span two pages of IDs. Sync, cache and content budgets stay bounded. */
export function readingWindow(earlier: ReadingWindow, later: ReadingWindow, direction: 'older' | 'newer') {
  const older = direction === 'older';
  const next = older ? earlier : later;
  const left = (earlier.display ?? earlier.thread).turns;
  const right = (later.display ?? later.thread).turns;
  if (!left?.length || !right?.length || earlier.thread.id !== later.thread.id) return next;
  const turns = joinTurns(left, right);
  if (!turns) return next;
  const combined = { ...later.thread, turns };
  const { thread: display, cut } = residentHistory(combined, older, displayBudget);
  if (historyChars(display) > HISTORY_CONTENT_CHARS) return next;
  const rows = display.turns!.reduce((count, turn) => count + groupConsecutiveActivities(turn.items).length, 0);
  if (rows > HISTORY_ENTRY_LIMIT) return next;
  if (older || !cut) return { ...earlier, display };
  const { thread } = residentHistory(display, true);
  return { thread, page: residentPage(thread, true), display };
}

/** Start a forward read at the right edge, even immediately after reversing direction. */
export function newerPage(view: ReadingWindow) {
  return view.display ? residentHistory(view.display).thread : view.thread;
}
