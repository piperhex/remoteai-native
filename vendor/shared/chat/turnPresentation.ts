import type { Item, Turn } from '../remote-chat/client/types';
import { changedFiles, parseDiff } from './diff';
import { followsStoppedTurn } from '../conversation/continuation';
import { turnElapsedMs } from '../conversation/turnTiming';
import { groupVisibleTurns } from '../conversation/visibleTurnGroups';
import type { EarlierRequestError, TurnMessageGroup } from '../conversation/turnMessageGroups';
import { processOutputs } from '../conversation/processDetails';
import type { TurnRequestError } from '../conversation/turnRequestErrors';
export { groupTurnItems } from './turnGroups';

export type MessageEntry = { id: string; kind: 'message' | 'process'; turn: Turn; item: Item };
export type WorkEntry = { id: string; kind: 'work'; turn: Turn; items: Item[]; inline: boolean; timed?: boolean };
export type TurnEntry = MessageEntry | WorkEntry | { id: string; kind: 'summary'; turn: Turn }
  | { id: string; kind: 'error'; turn: Turn; error: TurnRequestError; earlier?: EarlierRequestError[] }
  | { id: string; kind: 'duration'; turn: Turn };

// History reducers replace changed turns. Reuse unchanged turns without retaining discarded conversations.
const entryCache = new WeakMap<TurnMessageGroup[], Map<boolean, TurnEntry[]>>();

/** Rejected or still-running edits are not completed file changes. A net diff takes precedence. */
export function completedTurnFiles(turn: Turn) {
  if (turn.reviewDeferred) return [];
  if (typeof turn.diff === 'string') return parseDiff(turn.diff);
  const items = turn.reviewEdits?.length && turn.status !== 'inProgress' ? turn.reviewEdits : processOutputs(turn.items);
  return changedFiles(items.filter((item) => item.type === 'fileChange'
    && !['declined', 'failed', 'inProgress'].includes(item.status ?? ''))
    .flatMap((item) => item.changes ?? []));
}

function hasSummary(turn: Turn) {
  return Boolean(turn.plan?.length || typeof turn.diff === 'string' || turn.reviewIncomplete || turn.reviewDeferred
    || turn.workspaceObservation?.paths.length
    || turn.status === 'interrupted' || turn.status === 'failed' || completedTurnFiles(turn).length
    || processOutputs(turn.items).some((item) => item.type === 'imageGeneration'
      && (item.status === 'completed' || item.status === 'failed' || !!item.failure)));
}

/** Stable group IDs keep open drawers and measured list cells attached during streamed updates. */
export function conversationEntries(turns: Turn[], inlineTurns: ReadonlyMap<string, boolean> = new Map()): TurnEntry[] {
  const visible = groupVisibleTurns(turns.map((turn, index) => ({
    turn, items: turn.items, followsInterruption: followsStoppedTurn(turns[index - 1]),
  })));
  return visible.flatMap(({ turn, groups, foldedTail }) => {
    const inline = inlineTurns.get(turn.id) ?? ['inProgress', 'interrupted', 'failed'].includes(turn.status);
    const cached = entryCache.get(groups)?.get(inline);
    if (cached) return cached;
    const entries = turnEntries(turn, groups, { inline, foldedTail });
    const cache = entryCache.get(groups) ?? new Map<boolean, TurnEntry[]>();
    cache.set(inline, entries);
    entryCache.set(groups, cache);
    return entries;
  });
}

function turnEntries(turn: Turn, groups: TurnMessageGroup[], options: { inline: boolean; foldedTail: boolean }) {
  const { inline, foldedTail } = options;
  const entries: TurnEntry[] = groups.flatMap(group => groupEntries(group, turn, inline));
  const response = entries.findIndex(entry => entry.kind !== 'message' || entry.item.type !== 'userMessage');
  if ((!foldedTail || response >= 0) && turn.status !== 'inProgress' && turnElapsedMs(turn, 0) != null) {
    const first = entries[response];
    if (first?.kind === 'work') first.timed = true;
    else entries.splice(response < 0 ? entries.length : response, 0,
      { id: `${turn.id}:duration`, kind: 'duration', turn });
  }
  if (!foldedTail && !turn.historyEndsMidTurn && hasSummary(turn)) {
    entries.push({ id: `${turn.id}:summary`, kind: 'summary', turn });
  }
  return entries;
}

function groupEntries(group: TurnMessageGroup, turn: Turn, inline: boolean): TurnEntry[] {
  if (group.type === 'error') return [{ id: group.key, kind: 'error', turn, error: group.error, earlier: group.earlier }];
  if (group.type === 'message') return [{ id: `${turn.id}:message:${group.key}`,
    kind: 'message', turn, item: group.items[0] }];
  const work: WorkEntry = { id: `${turn.id}:work:${group.key}`,
    kind: 'work', turn, items: group.items, inline };
  if (!inline) return [work];
  return [work, ...group.items.map((item): MessageEntry => ({
    id: `${turn.id}:message:${item.id}`, kind: 'process', turn, item,
  }))];
}

/** Loading an earlier page can prepend activities to an already-open process group. */
export function findWorkEntry(entries: TurnEntry[], id: string): WorkEntry | undefined {
  return entries.find((entry): entry is WorkEntry => entry.kind === 'work'
    && (entry.id === id || entry.items.some((item) => `${entry.turn.id}:work:${item.id}` === id)));
}
