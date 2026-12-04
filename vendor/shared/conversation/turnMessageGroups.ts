import { groupTurnItems, type TurnItemGroup } from "../chat/turnGroups";
import { hasVisibleProcessContent } from "../chat/processContent";
import { visibleContinuationItems } from "./continuation";
import { requestErrorPosition, timelineRequestErrors, type TurnRequestError }
  from "./turnRequestErrors";
import type { Item, Turn } from "./types";

type ErrorGroup = { type: "error"; key: string; error: TurnRequestError; count?: number };
type MessageGroup = { type: "work" | "message"; key: string; items: Item[] };
export type TurnMessageGroup = MessageGroup | ErrorGroup;
interface GroupOptions {
  visible: Set<string>;
  continuation: Set<string>;
  boundaries: Map<string | null, ErrorGroup[]>;
}

function errorBoundaries(turn: Turn, visible: Set<string>): Map<string | null, ErrorGroup[]> {
  const firstVisible = turn.items.findIndex((item) => visible.has(item.id));
  let lastVisible = turn.items.length - 1;
  while (lastVisible >= 0 && !visible.has(turn.items[lastVisible].id)) lastVisible--;
  const boundaries = new Map<string | null, ErrorGroup[]>();
  for (const error of timelineRequestErrors(turn)) {
    // Host IDs describe a specific item, which may be on an older history page.
    if (turn.historyStartsMidTurn && error.afterItemId === null) continue;
    if (error.error?.eventId && error.afterItemId && !turn.items.some(item => item.id === error.afterItemId)) continue;
    const position = requestErrorPosition(turn, error);
    if ((firstVisible > 0 && position <= firstVisible) || position < firstVisible || (lastVisible >= 0 && position > lastVisible + 1)) continue;
    const anchor = turn.items[position - 1]?.id ?? null;
    boundaries.set(anchor, [...(boundaries.get(anchor) ?? []), { type: "error", key: error.id, error }]);
  }
  return boundaries;
}

function splitText(item: Item, errors: ErrorGroup[], type: MessageGroup['type']): TurnMessageGroup[] {
  const text = item.text ?? '';
  const result: TurnMessageGroup[] = [];
  let from = 0;
  const append = (to: number) => {
    if (to <= from) return;
    const id = from ? `${item.id}:after-error:${from}` : item.id;
    result.push({ type, key: id, items: [{ ...item, id, sourceMessageId: item.id, text: text.slice(from, to) }] });
    from = to;
  };
  for (const group of errors) {
    append(Math.min(text.length, group.error.anchorOutputLength ?? text.length));
    result.push(group);
  }
  append(text.length);
  return result;
}

function splitGroup(group: TurnItemGroup, { visible, continuation, boundaries }: GroupOptions): TurnMessageGroup[] {
  const result: TurnMessageGroup[] = [];
  let segment: MessageGroup | undefined;
  for (const item of group.items) {
    const errors = boundaries.get(item.id);
    if (errors && visible.has(item.id) && item.type === 'agentMessage' && item.text
      && errors.some(group => (group.error.anchorOutputLength ?? Infinity) < item.text!.length)) {
      result.push(...splitText(item, errors, group.type));
      segment = undefined;
      continue;
    }
    if (visible.has(item.id) && continuation.has(item.id)
      && (group.type !== "work" || hasVisibleProcessContent(item))) {
      if (!segment) {
        segment = { type: group.type, key: item.id, items: [] };
        result.push(segment);
      }
      segment.items.push(item);
    }
    if (!errors) continue;
    result.push(...errors);
    segment = undefined;
  }
  return result;
}

/** Split process groups at errors so collapsing or extending activities cannot move a notice. */
export function turnMessageGroups(turn: Turn, options: { visibleItems: Item[]; followsInterruption: boolean }) {
  const visible = new Set(options.visibleItems.map((item) => item.id));
  const continuation = new Set((options.followsInterruption
    ? visibleContinuationItems(turn.items) : turn.items).map((item) => item.id));
  const boundaries = errorBoundaries(turn, visible);
  return [...(boundaries.get(null) ?? []), ...groupTurnItems(turn.items)
    .flatMap((group) => splitGroup(group, { visible, continuation, boundaries }))];
}
