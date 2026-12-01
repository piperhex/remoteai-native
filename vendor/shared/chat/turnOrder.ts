import type { Turn } from '../conversation/types';
import { mergeItemOrder } from './itemOrder';

// Some engines report start times only to the second. Their UUIDv7 turn IDs retain millisecond order.
const UUID_V7 = /^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
function startsBefore(a: Turn, b: Turn) {
  if (a.startedAt != null && b.startedAt != null && a.startedAt !== b.startedAt) return a.startedAt < b.startedAt;
  return UUID_V7.test(a.id) && UUID_V7.test(b.id) && a.id.slice(0, 13) < b.id.slice(0, 13);
}

/** Insert an omitted turn without moving or sorting any turns returned by the server. */
export function insertHistoryTurn(turns: Turn[], turn: Turn, fallback = turns.length) {
  let position = fallback;
  for (const [index, entry] of turns.entries()) {
    if (startsBefore(turn, entry)) { position = index; break; }
    if (index >= position && startsBefore(entry, turn)) position = index + 1;
  }
  turns.splice(position, 0, turn);
}

export function orderedHistoryTurns(snapshot: Turn[], live: Turn[], merged: Map<string, Turn>, latestOnly = false) {
  const result = snapshot.map(turn => merged.get(turn.id)!);
  if (result.length === merged.size) return result;
  const known = new Set(snapshot.map(turn => turn.id));
  const order = mergeItemOrder(snapshot, live.filter(turn => merged.has(turn.id)));
  // A lifecycle-only resume can supply a new tail without any timestamps or overlapping turns.
  let next: Turn | undefined = latestOnly && !live.some(turn => known.has(turn.id)) ? result[0] : undefined;
  for (let index = order.length - 1; index >= 0; index--) {
    const turn = merged.get(order[index])!;
    if (!known.has(turn.id)) insertHistoryTurn(result, turn, next ? result.indexOf(next) : result.length);
    next = turn;
  }
  return result;
}
