import type { Fold } from './folding';

const localScroll = new WeakMap<HTMLElement, { top: number; left: number }>();

export function isFoldScroll(pane: HTMLElement) {
  const position = localScroll.get(pane);
  localScroll.delete(pane);
  return position?.top === pane.scrollTop && position.left === pane.scrollLeft;
}

function anchor(pane: HTMLElement | null, fold: Fold) {
  const selector = '[data-fold="' + fold.id + '"]';
  const row = pane?.querySelector<HTMLElement>(selector);
  if (!pane || !row) return;
  const focused = row.contains(document.activeElement);
  const old = pane.scrollTop;
  const top = row.offsetTop - old;
  const left = pane.dataset.side === 'left';
  const first = left ? fold.oldStart : fold.newStart;
  const line = fold.edge === 'start' ? first + fold.count - 1 : first;
  const visible = top < pane.clientHeight && top + row.offsetHeight > 0;
  const height = pane.scrollHeight;
  const restore = (target = top) => {
    const next = pane.querySelector<HTMLElement>(selector);
    const shown = next ?? pane.querySelector<HTMLElement>('[data-line="' + line + '"]');
    if (!visible) pane.scrollTop = old + (top < 0 ? pane.scrollHeight - height : 0);
    else if (shown && fold.edge !== 'start') pane.scrollTop = shown.offsetTop - target;
    else pane.scrollTop = old;
    localScroll.set(pane, { top: pane.scrollTop, left: pane.scrollLeft });
    if (focused) (next?.querySelector('button') ?? pane).focus({ preventScroll: true });
  };
  return { focused, top, visible, restore };
}

/** Keep the clicked row stationary. With sync on, line up matching context across uneven insertions. */
export function captureFold(left: HTMLElement | null, right: HTMLElement | null, fold: Fold, synced: boolean) {
  const first = anchor(left, fold);
  const second = anchor(right, fold);
  const selected = second?.focused || !first?.visible ? second : first;
  const top = synced && selected?.visible ? selected.top : undefined;
  return () => { first?.restore(top); second?.restore(top); };
}
