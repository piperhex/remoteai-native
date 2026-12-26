import { CONNECTION_ERRORS } from '../connectionErrors';
import { ConnectionRetryHistory } from '../../conversation/connectionRetryHistory';
import { applyHistoryDelta, HistoryVersionCache, type HistoryVersion } from '../historySync';
import { hasHistoryCursor, type HistoryWindow, type PagedHistoryDelta } from '../historyPage';
import type { Thread } from './types';
import type { HistoryVersionSource } from './historyPreparation';

type HistoryRequest = { operation: 'syncHistory'; threadId: string; known: HistoryVersion; window: HistoryWindow };

export class HistoryReader {
  private generation = 0;
  readonly retries = new ConnectionRetryHistory();
  constructor(private readonly request: (body: HistoryRequest) => Promise<PagedHistoryDelta>,
    private readonly versions: HistoryVersionSource = new HistoryVersionCache()) {}

  reset() { this.generation++; }

  async read(selected: Thread, window: HistoryWindow, isCurrent?: () => boolean) {
    const generation = this.generation;
    const check = () => {
      if (generation !== this.generation || isCurrent?.() === false) throw new Error('聊天连接已更新，请重试。');
    };
    check();
    const preparation = this.versions.read(selected);
    const known = preparation instanceof Promise ? await preparation : preparation;
    check();
    const read = (window: HistoryWindow) => this.retries.read(selected.id, async () => {
      const result = await this.request({ operation: 'syncHistory', threadId: selected.id, known, window });
      check();
      if (typeof result?.page?.hasMore !== 'boolean') throw new Error(CONNECTION_ERRORS.invalid);
      return { thread: applyHistoryDelta(selected, result), page: result.page };
    });
    const result = await read(window);
    // Older PCs truncate from the end of an entire group. Retry by raw item only if that lost the cursor.
    if (window.older && window.start && window.deferProcesses !== false && result.page.hasNewer
      && !hasHistoryCursor(result.thread, window.start)) {
      check();
      return read({ ...window, deferProcesses: false });
    }
    return result;
  }
}
