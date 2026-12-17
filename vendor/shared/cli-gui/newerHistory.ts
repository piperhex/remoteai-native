import { boundedCliHistory, mergeEntries, sameHistory } from './historyWindow';
import type { CliCursor, CliHistory } from './types';

type Read = (cursor: CliCursor) => Promise<CliHistory>;
const PAGE_STEP = 50;

/** Existing hosts expose exclusive before-cursors. Seek just beyond the visible records, within this replay. */
export async function nextCliPage(previous: CliHistory, live: CliHistory, read: Read) {
  const end = previous.entries.at(-1)?.last;
  if (!live.cursor || end === undefined || !sameHistory(previous, live)) return;
  const first = live.entries[0]?.first;
  if (first === undefined || first <= end + 1) return live;
  let upper = first;
  let step = PAGE_STEP;
  let next = live;
  while (upper > end + 1) {
    const seq = Math.min(upper, end + 1 + step);
    const page = await read({ epoch: live.cursor.epoch, seq });
    if (!sameHistory(previous, page)) return;
    const start = page.entries[0]?.first;
    if (start !== undefined && start >= seq) return;
    if ((page.entries.at(-1)?.last ?? end) <= end) {
      // A projected entry may span many sequence numbers, or leave a gap before the next visible record.
      if (seq === upper) break;
      step *= 2;
      continue;
    }
    if (start === undefined) return;
    next = page;
    upper = start;
  }
  return next;
}

/** Keep the visible suffix and advance a bounded window. Live session state wins over any paged snapshot. */
export function advanceCliHistory(previous: CliHistory, page: CliHistory, live: CliHistory) {
  const end = page.entries.at(-1)?.last;
  const reached = end !== undefined && (live.entries[0]?.first ?? Infinity) <= end + 1;
  const newer = reached ? mergeEntries(page.entries, live.entries) : page.entries;
  const overlap = previous.entries.slice(Math.floor(previous.entries.length / 2));
  const entries = mergeEntries(overlap, newer);
  const first = entries[0]?.first;
  const cursor = live.cursor && first !== undefined ? { ...live.cursor, seq: first } : live.cursor;
  const hasOlder = previous.hasOlder || first !== previous.entries[0]?.first;
  const bounded = boundedCliHistory({ ...live, cursor, hasOlder, entries }, true);
  return { history: bounded.history, reached: reached && !bounded.cut };
}
