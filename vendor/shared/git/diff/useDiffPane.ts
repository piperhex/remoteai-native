import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DiffLayout, type Viewport } from './layout';
import type { Block, Side } from './model';
import { setLocalScroll } from './position';

interface Target { row: number; offset: number; focus?: number }
interface Page extends Viewport { layout: DiffLayout; target?: Target }

function measureWrapped(element: HTMLElement, layout: DiffLayout) {
  let changed = false;
  for (const row of element.querySelectorAll<HTMLElement>('.git-diff-line[data-row]')) {
    const height = Number.parseFloat(getComputedStyle(row).height);
    if (height && layout.measure(Number(row.dataset.row), height)) changed = true;
  }
  return changed;
}

function restore(element: HTMLDivElement, layout: DiffLayout, target: Target) {
  setLocalScroll(element, layout.top(target.row) - target.offset);
  if (target.focus !== undefined) {
    const button = element.querySelector<HTMLElement>('[data-fold="' + target.focus + '"] button');
    (button ?? element).focus({ preventScroll: true });
  }
}

function sameWindow(a: Page | undefined, b: Page) {
  return a?.layout === b.layout && a.first === b.first && a.end === b.end && a.above === b.above && a.below === b.below;
}

/** Each side tracks its own virtual offsets. Wrapped lines are measured only while mounted. */
export function useDiffPane(blocks: Block[], side: Side, wrap: boolean, annotated = false) {
  const element = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => new DiffLayout(blocks, side), [blocks, side, wrap]);
  const [page, update] = useState<Page>();
  const viewport = page?.layout === layout ? page : undefined;
  const paint = useCallback((target?: Target) => {
    const node = element.current;
    if (!node) return;
    const top = target ? layout.top(target.row) - target.offset : node.scrollTop;
    const next = { ...layout.window(top, node.clientHeight), layout, target };
    update(current => !target && sameWindow(current, next) ? current : next);
  }, [layout]);

  useLayoutEffect(() => {
    const node = element.current;
    const probe = node?.querySelector<HTMLElement>('.git-diff-probe');
    const source = probe?.parentElement;
    if (!node || !probe || !source) return;
    const resize = () => {
      const height = Number.parseFloat(getComputedStyle(probe).height);
      const padding = Number.parseFloat(getComputedStyle(source).paddingTop) || 0;
      const row = layout.rowAt(node.scrollTop);
      const offset = layout.top(row) - node.scrollTop;
      // A sticky annotation changes wrapping without resizing the scrolling pane.
      const gutter = node.querySelector<HTMLElement>('.git-diff-gutter')?.offsetWidth ?? 0;
      source.style.setProperty('--gd-pane-width', node.clientWidth + 'px');
      if (layout.resize(node.clientWidth - gutter, height, padding)) {
        source.style.minWidth = '';
        paint({ row, offset });
      } else paint();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    observer.observe(probe);
    return () => observer.disconnect();
  }, [layout, paint, annotated]);

  useLayoutEffect(() => {
    const node = element.current;
    if (!node || !viewport) return;
    const row = layout.rowAt(node.scrollTop);
    const offset = layout.top(row) - node.scrollTop;
    const changed = wrap && measureWrapped(node, layout);
    const source = node.firstElementChild as HTMLElement;
    // Don't shrink the horizontal scroll range when its longest visible line leaves the window.
    if (!wrap && source.offsetWidth > node.clientWidth) source.style.minWidth = source.offsetWidth + 'px';
    if (viewport.target) restore(node, layout, viewport.target);
    else if (changed) setLocalScroll(node, layout.top(row) - offset);
    if (changed || viewport.target) paint();
  }, [layout, viewport, wrap, paint, annotated]);

  const reveal = (index: number) => {
    const height = element.current?.clientHeight ?? 0;
    const row = layout.changes[index]?.start ?? 0;
    paint({ row, offset: layout.top(row) < height * .65 ? height : height * .35 });
  };
  return { element, layout, viewport: viewport ?? layout.window(0, 0), paint, reveal };
}

export type DiffPane = ReturnType<typeof useDiffPane>;
