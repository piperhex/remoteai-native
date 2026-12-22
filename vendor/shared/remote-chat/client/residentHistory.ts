import { HISTORY_CONTENT_CHARS, HISTORY_ENTRY_LIMIT, historyChars, historyPreview, TOOL_PREVIEW_CHARS }
  from '../../chat/historyBudget';
import { summarizeTool } from '../../conversation/toolDetails';
import { preserveRetryRecovery } from '../../conversation/turnRequestErrors';
import type { Item, Thread, Turn } from './types';
import type { HistoryCursor, HistoryPage, HistoryWindow } from '../historyPage';

const fullBudget = { entries: HISTORY_ENTRY_LIMIT, chars: HISTORY_CONTENT_CHARS };
const pageBudget = { entries: Math.floor(HISTORY_ENTRY_LIMIT / 2), chars: Math.floor(HISTORY_CONTENT_CHARS / 2) };

function previewItem(item: Item, threadId: string, turnId: string, itemLimit: number): Item {
  const size = historyChars(item);
  if (size <= TOOL_PREVIEW_CHARS) return item;
  const tool = summarizeTool(item, threadId, turnId);
  if (tool !== item && historyChars(tool) <= TOOL_PREVIEW_CHARS) return tool;
  if (size <= itemLimit) return item;
  const content = item.content?.[0];
  const text = item.text ?? item.summary?.[0] ?? (typeof content === 'string' ? content : content?.text) ?? '…';
  return { id: item.id, type: item.type, status: item.status, phase: item.phase,
    text: historyPreview(text), ...(item.type === 'reasoning' && { summary: [historyPreview(text)] }),
    deferredBody: true, detailsRef: { threadId, turnId, itemId: item.id } };
}

/** Two consecutive bodies must fit together even when each belongs to a different partial turn. */
function turnBudget(turn: Turn, older: boolean, slot: number) {
  const safe = preserveRetryRecovery(turn);
  const metadata = historyChars({ ...safe, items: undefined });
  const marker = (key: 'historyStartsMidTurn' | 'historyEndsMidTurn') => key in safe ? 0 : key.length + 1;
  const start = marker('historyStartsMidTurn');
  const end = marker('historyEndsMidTurn');
  // historyChars counts the array index of the turn and that of its item, both one digit for a pair.
  const itemLimit = slot - metadata - start - end - 2;
  return { safe, metadata, itemLimit, boundary: older ? end : start };
}

function previewTurn(turn: Turn): Turn {
  if (historyChars({ ...turn, items: undefined }) <= HISTORY_CONTENT_CHARS / 4) return turn;
  const trimDiff = historyChars(turn.diff) > TOOL_PREVIEW_CHARS;
  const trimEdits = historyChars(turn.reviewEdits) > TOOL_PREVIEW_CHARS;
  const requestErrors = preserveRetryRecovery(turn).requestErrors?.map(record => {
    if (!record.error || historyChars(record.error) <= TOOL_PREVIEW_CHARS) return record;
    const { message, additionalDetails, eventId, occurredAtMs, retryAtMs, codexErrorInfo } = record.error;
    return { ...record, error: { message: historyPreview(message), eventId, occurredAtMs, retryAtMs,
      additionalDetails: additionalDetails && historyPreview(additionalDetails),
      codexErrorInfo: typeof codexErrorInfo === 'string' ? codexErrorInfo : undefined } };
  });
  return { ...turn, diff: trimDiff ? undefined : turn.diff, reviewEdits: trimEdits ? [] : turn.reviewEdits,
    reviewIncomplete: turn.reviewIncomplete || (!turn.reviewDeferred && (trimDiff || trimEdits)),
    planExplanation: turn.planExplanation && historyPreview(turn.planExplanation),
    plan: historyChars(turn.plan) <= TOOL_PREVIEW_CHARS ? turn.plan : undefined,
    error: historyChars(turn.error) <= TOOL_PREVIEW_CHARS ? turn.error : undefined,
    retryError: historyChars(turn.retryError) <= TOOL_PREVIEW_CHARS ? turn.retryError : undefined,
    requestErrors };
}

// Keep the newest records for live state and the oldest records for an explicitly requested reading window.
export function residentHistory(thread: Thread, older = false, budget = fullBudget) {
  const header = { ...thread, turns: undefined };
  if (historyChars(header) > HISTORY_CONTENT_CHARS / 4) {
    thread = { ...thread, preview: historyPreview(thread.preview), name: thread.name && historyPreview(thread.name) };
  }
  const source = thread.turns ?? [];
  const turns: Turn[] = [];
  let entries = 0;
  let chars = historyChars({ ...thread, turns: undefined });
  const slot = Math.floor((HISTORY_CONTENT_CHARS - chars) / 2);
  let changed = false;
  let cut = false;
  const step = older ? 1 : -1;
  for (let t = older ? 0 : source.length - 1; t >= 0 && t < source.length && !cut; t += step) {
    // Empty lifecycle turns have no item cursor. Keep the last one for read receipts, and keep room for messages.
    if (!source[t].items.length && t !== source.length - 1 && source.length > HISTORY_ENTRY_LIMIT) {
      changed = true; continue;
    }
    const turn = previewTurn(source[t]);
    changed ||= turn !== source[t];
    const { safe, metadata, itemLimit, boundary } = turnBudget(turn, older, slot);
    chars += metadata + String(turns.length).length;
    if (entries && (entries >= budget.entries || chars > budget.chars)) { cut = true; break; }
    if (!turn.items.length) entries++;
    const items = [];
    let projected = false;
    for (let i = older ? 0 : turn.items.length - 1; i >= 0 && i < turn.items.length; i += step) {
      const original = turn.items[i];
      const item = previewItem(original, thread.id, turn.id, itemLimit);
      chars += historyChars(item) + String(items.length).length;
      const reserve = items.length + 1 < turn.items.length ? boundary : 0;
      if (entries && (entries >= budget.entries || chars + reserve > budget.chars)) { cut = true; break; }
      entries++;
      items.push(item);
      projected ||= item !== original;
    }
    if (!items.length && turn.items.length) break;
    if (!older) items.reverse();
    changed ||= projected || cut;
    turns.push(projected || cut ? { ...safe,
      ...(cut && (older ? { historyEndsMidTurn: true } : { historyStartsMidTurn: true })), items } : turn);
  }
  if (!older) turns.reverse();
  return { thread: changed || cut ? { ...thread, turns } : thread, cut };
}

/** A single expanded process can dwarf the wire budget. Count backwards from the reader's cursor
 * before filling the rest of the window forwards, so an older read always returns adjacent items. */
function adjacentStart(thread: Thread, start: HistoryCursor) {
  const source = thread.turns ?? [];
  const t = source.findIndex(turn => turn.id === start.turnId);
  const i = source[t]?.items.findIndex(item => item.id === start.itemId) ?? -1;
  if (i < 0) return;
  const turns = source.slice(0, t);
  if (i) turns.push({ ...source[t], items: source[t].items.slice(0, i) });
  const prefix = residentHistory({ ...thread, turns }, false, pageBudget);
  if (!prefix.cut) return;
  const first = prefix.thread.turns?.find(turn => turn.items.length);
  if (!first) return;
  const index = source.findIndex(turn => turn.id === first.id);
  const turn = source[index];
  const offset = turn.items.findIndex(item => item.id === first.items[0].id);
  const head = offset > 0 ? { ...preserveRetryRecovery(turn), items: turn.items.slice(offset),
    historyStartsMidTurn: true } : turn;
  return { ...thread, turns: [head, ...source.slice(index + 1)] };
}

export function residentWindow(thread: Thread, window: HistoryWindow) {
  const adjacent = window.older && window.start ? adjacentStart(thread, window.start) : undefined;
  const result = residentHistory(adjacent ?? thread, window.older || window.newer);
  return { ...result, trimmedStart: Boolean(adjacent) };
}

export function residentPage(thread: Thread, hasMore: boolean): HistoryPage {
  const first = thread.turns?.find(turn => turn.items.length);
  return { hasMore: Boolean(hasMore && first), start: first ? { turnId: first.id, itemId: first.items[0].id } : undefined };
}
