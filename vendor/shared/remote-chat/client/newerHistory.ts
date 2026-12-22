import { hasHistoryCursor, historyEndId, type HistoryCursor, type HistoryPage, type HistoryWindow }
  from '../historyPage';
import { residentHistory, residentPage } from './residentHistory';
import type { Thread } from './types';

type Page = { thread: Thread; page: HistoryPage };
type Read = (window: HistoryWindow) => Promise<Page | null>;

function bounded(result: Page): Page {
  const { thread, cut } = residentHistory(result.thread, true);
  return { thread, page: { ...residentPage(thread, result.page.hasMore), hasNewer: cut || result.page.hasNewer } };
}

/** A single visible activity row can represent hundreds of consecutive raw items. */
function overlappingStart(cursors: HistoryCursor[], visibleId?: string) {
  const middle = Math.floor(cursors.length / 2);
  if (!visibleId) return cursors[middle];
  const first = cursors.findIndex(({ turnId, itemId }) => visibleId === itemId
    || visibleId === `${turnId}:message:${itemId}` || visibleId === `${turnId}:work:${itemId}`
    || visibleId === `${turnId}:activities:${itemId}`);
  // Starting at the very first item would request the identical window on a page that already fits.
  return cursors[first > 0 ? Math.min(middle, first) : middle];
}

export async function readNewerHistory(
  previous: Thread, live: Page, read: Read, visibleId?: string,
): Promise<Page | null> {
  const cursors = previous.turns?.flatMap(turn => turn.items.map(item => ({ turnId: turn.id, itemId: item.id })));
  const end = cursors?.at(-1);
  if (!cursors || !end) return live;
  const start = overlappingStart(cursors, visibleId);
  if (hasHistoryCursor(live.thread, start) && hasHistoryCursor(live.thread, end)) return live;

  const result = await read({ start, newer: true, bounded: true });
  if (!result) return null;
  let next = bounded(result);
  if (result.page.trimmedOlder && !hasHistoryCursor(next.thread, end)) {
    // Older hosts ignore "newer" and trim from the front. Their older reads keep the adjacent page.
    const compatible = await read({ start: end, older: true, bounded: true, deferProcesses: false });
    if (!compatible) return null;
    next = bounded(compatible);
  }
  if (next.page.hasNewer && (!hasHistoryCursor(next.thread, end)
    || historyEndId(next.thread.turns) === historyEndId(previous.turns))) {
    // Large bodies can exhaust the byte budget before the overlapping half finishes.
    const adjacent = await read({ start: end, newer: true, bounded: true });
    if (!adjacent) return null;
    next = bounded(adjacent);
  }
  return next;
}
