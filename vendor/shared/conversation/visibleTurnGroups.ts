import { turnMessageGroups, type TurnMessageGroup } from './turnMessageGroups';
import type { Item, Turn } from './types';

interface VisibleTurn { turn: Turn; items: Item[]; followsInterruption: boolean }
const fullTurns = new WeakMap<Turn, Map<boolean, TurnMessageGroup[]>>();

function visibleGroups({ turn, items, followsInterruption }: VisibleTurn) {
  const options = { visibleItems: items, followsInterruption };
  if (items !== turn.items) return turnMessageGroups(turn, options);
  const cached = fullTurns.get(turn) ?? new Map<boolean, TurnMessageGroup[]>();
  if (!cached.has(followsInterruption)) {
    cached.set(followsInterruption, turnMessageGroups(turn, options));
    fullTurns.set(turn, cached);
  }
  return cached.get(followsInterruption)!;
}

function hasTrailingContent(turn: Turn) {
  return turn.status === 'interrupted' || turn.plan?.length || typeof turn.diff === 'string' || turn.reviewDeferred
    || turn.reviewIncomplete || turn.reviewHasEdits || turn.savedReviewResult || turn.workspaceObservation?.paths.length
    || turn.reviewEdits?.length
    || turn.items.some(item => ['fileChange', 'imageGeneration', 'processSummary'].includes(item.type));
}

/** A hidden continuation prompt can leave adjacent failures in two successive turns. */
export function groupVisibleTurns(entries: VisibleTurn[]) {
  const result = entries.map(entry => ({ ...entry, groups: visibleGroups(entry), foldedTail: false }));
  for (let i = 1; i < result.length; i++) {
    const previous = result[i - 1];
    const current = result[i];
    const last = previous.groups.at(-1);
    const first = current.groups[0];
    if (last?.type !== 'error' || first?.type !== 'error' || !current.followsInterruption
      || hasTrailingContent(previous.turn)) continue;
    current.groups = [{ ...first, key: last.key, earlier: [
      ...last.earlier ?? [], { turn: previous.turn, record: last.error }, ...first.earlier ?? [],
    ] }, ...current.groups.slice(1)];
    previous.groups = previous.groups.slice(0, -1);
    previous.foldedTail = true;
  }
  return result;
}
