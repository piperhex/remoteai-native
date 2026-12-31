import type { Fold } from './folding';
import type { DiffPane } from './useDiffPane';

const localScroll = new WeakMap<HTMLElement, { top: number; left: number }>();

export function setLocalScroll(pane: HTMLElement, top: number) {
  pane.scrollTop = top;
  localScroll.set(pane, { top: pane.scrollTop, left: pane.scrollLeft });
}

export function isLocalScroll(pane: HTMLElement) {
  const position = localScroll.get(pane);
  localScroll.delete(pane);
  return position?.top === pane.scrollTop && position.left === pane.scrollLeft;
}

function anchor({ element, layout }: DiffPane, fold: Fold) {
  const pane = element.current;
  const section = layout.folds.get(fold.id);
  if (!pane || !section) return;
  const row = pane.querySelector<HTMLElement>('[data-fold="' + fold.id + '"]');
  const focused = row?.contains(document.activeElement);
  const old = pane.scrollTop;
  const top = layout.top(section.start) - old;
  const visible = top < pane.clientHeight && layout.top(section.end) > old;
  const restore = (next: DiffPane, target = top) => {
    const focus = focused ? fold.id : undefined;
    if (!visible && top < 0) {
      next.paint({ row: next.layout.total, offset: layout.top(layout.total) - old });
    } else if (visible && fold.edge !== 'start') {
      const start = next.layout.foldAnchor(fold) ?? section.start;
      next.paint({ row: start, offset: target, focus });
    } else next.paint({ row: 0, offset: next.layout.top(0) - old, focus });
  };
  return { focused, top, visible, restore };
}

/** Keep the clicked row stationary. With sync on, line up matching context across uneven insertions. */
export function captureFold(left: DiffPane, right: DiffPane, fold: Fold, synced: boolean) {
  const first = anchor(left, fold);
  const second = anchor(right, fold);
  const selected = second?.focused || !first?.visible ? second : first;
  const top = synced && selected?.visible ? selected.top : undefined;
  return (a: DiffPane, b: DiffPane) => { first?.restore(a, top); second?.restore(b, top); };
}
