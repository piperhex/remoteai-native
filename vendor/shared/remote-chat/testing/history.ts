import type { Thread } from '../client/types';
import { sliceHistory, type HistoryWindow, type PagedHistoryDelta } from '../historyPage';
import { historyDelta, type HistoryVersion } from '../historySync';

/** Match the desktop host's syncHistory response in transport fixtures. */
export function pagedHistoryDelta(thread: Thread, known?: HistoryVersion, window?: HistoryWindow): PagedHistoryDelta {
  const sliced = sliceHistory(thread, window);
  return { ...historyDelta(sliced.thread, known), page: sliced.page };
}
