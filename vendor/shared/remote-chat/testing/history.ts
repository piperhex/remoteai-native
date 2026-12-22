import type { Thread } from '../client/types';
import { historyResponsePage, sliceHistory, type HistoryWindow, type PagedHistoryDelta } from '../historyPage';
import { historyDelta, type HistoryVersion } from '../historySync';
import { processHistoryWork } from '../historyWork';

export function boundedHistoryDelta(thread: Thread, known?: HistoryVersion, window: HistoryWindow = {}) {
  const sliced = sliceHistory(thread, window);
  const result = processHistoryWork({ action: 'delta', thread: sliced.thread, known, window });
  if (result.action !== 'delta') throw new Error('Expected history data');
  return { ...result.delta, page: historyResponsePage(result.page, window, result.cut, sliced.page.hasMore) };
}

/** Match the desktop host's syncHistory response in transport fixtures. */
export function pagedHistoryDelta(thread: Thread, known?: HistoryVersion, window?: HistoryWindow): PagedHistoryDelta {
  const sliced = sliceHistory(thread, window);
  return { ...historyDelta(sliced.thread, known), page: sliced.page };
}
