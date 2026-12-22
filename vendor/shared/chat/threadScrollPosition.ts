export interface ThreadReadingPosition {
  messageId?: string;
  /** The leading work header and its first disclosure can both be re-keyed when a page joins the group. */
  nearby?: { messageId: string; delta: number }[];
  /** Top of the anchored message relative to the scrolling viewport. */
  top: number;
  offset: number;
}

const READING_ROWS = '[data-message-id], [data-reading-id]';
const NEARBY_ROW_LIMIT = 2;

/** Owned by a conversation controller, so identical IDs on different hosts never share a position. */
export class ThreadScrollPositions<P extends ThreadReadingPosition = ThreadReadingPosition> {
  private readonly positions = new Map<string, P>();

  get(id: string | null | undefined) { return id ? this.positions.get(id) : undefined; }
  remember(id: string | null | undefined, position: P) { if (id) this.positions.set(id, position); }
  forget(id: string | null | undefined) { if (id) this.positions.delete(id); }
  clear() { this.positions.clear(); }
}

export function captureThreadPosition(node: HTMLElement): ThreadReadingPosition {
  const viewport = node.getBoundingClientRect();
  const offset = node.scrollTop;
  const position: ThreadReadingPosition = { top: 0, offset };
  for (const element of node.querySelectorAll<HTMLElement>(READING_ROWS)) {
    const bounds = element.getBoundingClientRect();
    const messageId = element.dataset.readingId ?? element.dataset.messageId;
    if (!messageId || !bounds.height || bounds.bottom <= viewport.top) continue;
    if (bounds.top >= viewport.bottom) break;
    if (!position.messageId) {
      position.messageId = messageId;
      position.top = bounds.top - viewport.top;
    } else {
      const nearby = position.nearby ??= [];
      nearby.push({ messageId, delta: bounds.top - viewport.top - position.top });
      if (nearby.length === NEARBY_ROW_LIMIT) break;
    }
  }
  return position;
}

function readingOffset(node: HTMLElement, position: ThreadReadingPosition) {
  if (!position.messageId) return position.offset;
  const rows = Array.from(node.querySelectorAll<HTMLElement>(READING_ROWS));
  const anchors = [{ messageId: position.messageId, delta: 0 }, ...(position.nearby ?? [])];
  for (const { messageId, delta } of anchors) {
    const row = rows.find(element => (element.dataset.readingId ?? element.dataset.messageId) === messageId);
    if (!row?.getClientRects().length) continue;
    const top = row.getBoundingClientRect().top - node.getBoundingClientRect().top;
    return node.scrollTop + top - position.top - delta;
  }
}

export function restoreThreadPosition(node: HTMLElement, position: ThreadReadingPosition) {
  if (!node.clientHeight) return false;
  const target = readingOffset(node, position);
  if (target === undefined) return false;
  if (Math.abs(node.scrollTop - target) > 1) node.scrollTop = target;
  return true;
}
