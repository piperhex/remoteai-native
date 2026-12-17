import { historyEndId, type HistoryCursor, type HistoryPage, type HistoryWindow } from '../historyPage';
import { residentHistory, residentPage } from './residentHistory';
import type { Thread } from './types';

type Page = { thread: Thread; page: HistoryPage };
type Read = (window: HistoryWindow) => Promise<Page | null>;

function contains(thread: Thread, cursor: HistoryCursor) {
  return thread.turns?.find(turn => turn.id === cursor.turnId)?.items.some(item => item.id === cursor.itemId);
}

function bounded(result: Page): Page {
  const { thread, cut } = residentHistory(result.thread, true);
  return { thread, page: { ...residentPage(thread, result.page.hasMore), hasNewer: cut || result.page.hasNewer } };
}

/** Keep half the previous window so the visible rows survive eviction, even within one long turn. */
export async function readNewerHistory(previous: Thread, live: Page, read: Read): Promise<Page | null> {
  const cursors = previous.turns?.flatMap(turn => turn.items.map(item => ({ turnId: turn.id, itemId: item.id })));
  const end = cursors?.at(-1);
  if (!cursors || !end) return live;
  const start = cursors[Math.floor(cursors.length / 2)];
  if (contains(live.thread, start) && contains(live.thread, end)) return live;

  const result = await read({ start, newer: true, bounded: true });
  if (!result) return null;
  let next = bounded(result);
  if (result.page.trimmedOlder && !contains(next.thread, end)) {
    // Older hosts ignore "newer" and trim from the front. Their older reads keep the adjacent page.
    const compatible = await read({ start: end, older: true, bounded: true, deferProcesses: false });
    if (!compatible) return null;
    next = bounded(compatible);
  }
  if (next.page.hasNewer && (!contains(next.thread, end)
    || historyEndId(next.thread.turns) === historyEndId(previous.turns))) {
    // Large bodies can exhaust the byte budget before the overlapping half finishes.
    const adjacent = await read({ start: end, newer: true, bounded: true });
    if (!adjacent) return null;
    next = bounded(adjacent);
  }
  return next;
}
