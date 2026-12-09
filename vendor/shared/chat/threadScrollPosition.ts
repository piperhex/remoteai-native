export interface ThreadReadingPosition {
  messageId?: string;
  /** Top of the anchored message relative to the scrolling viewport. */
  top: number;
  offset: number;
}

const READING_ROWS = '[data-message-id], [data-reading-id]';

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
  for (const element of node.querySelectorAll<HTMLElement>(READING_ROWS)) {
    const bounds = element.getBoundingClientRect();
    if (bounds.height && bounds.bottom > viewport.top && bounds.top < viewport.bottom) {
      return { messageId: element.dataset.readingId ?? element.dataset.messageId, top: bounds.top - viewport.top, offset };
    }
  }
  return { top: 0, offset };
}

export function restoreThreadPosition(node: HTMLElement, position: ThreadReadingPosition) {
  if (!node.clientHeight) return false;
  let target = position.offset;
  if (position.messageId) {
    const row = Array.from(node.querySelectorAll<HTMLElement>(READING_ROWS))
      .find(element => (element.dataset.readingId ?? element.dataset.messageId) === position.messageId);
    if (!row?.getClientRects().length) return false;
    target = node.scrollTop + row.getBoundingClientRect().top - node.getBoundingClientRect().top - position.top;
  }
  if (Math.abs(node.scrollTop - target) > 1) node.scrollTop = target;
  return true;
}
