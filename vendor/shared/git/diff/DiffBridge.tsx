import { useLayoutEffect, useState } from 'react';
import type { Block, Tone } from './model';
import type { DiffLayout } from './layout';
import { isLocalScroll } from './position';
import type { DiffPane } from './useDiffPane';
import { ChangeCheck, type LineSelection } from './DiffLines';

interface Span { top: number; bottom: number }
interface Connector { index: number; left: Span; right: Span; tone: Tone }
interface FoldLink { id: number; left: number; right: number }
interface Drawing { height: number; visible: Connector[]; folds: FoldLink[] }
interface Pane { element: HTMLElement; layout: DiffLayout }
interface Props {
  left: DiffPane;
  right: DiffPane;
  changes: Block[];
  selection?: LineSelection;
  synced: boolean;
  active: number;
  expand?: (id: number, fully: boolean) => void;
}

function span({ element, layout }: Pane, index: number) {
  const { start, end } = layout.changes[index];
  return { top: layout.top(start) - element.scrollTop, bottom: layout.top(end) - element.scrollTop };
}

function middle({ element, layout }: Pane, id: number) {
  const { start, end } = layout.folds.get(id)!;
  return (layout.top(start) + layout.top(end)) / 2 - element.scrollTop;
}

function curve({ left, right }: Connector) {
  return 'M0 ' + left.top + ' C40 ' + left.top + ' 60 ' + right.top + ' 100 ' + right.top
    + ' V' + right.bottom + ' C60 ' + right.bottom + ' 40 ' + left.bottom + ' 0 ' + left.bottom + ' Z';
}

function counterpart({ element: from, layout: a }: Pane, { element: to, layout: b }: Pane) {
  const top = from.scrollTop;
  const end = from.scrollHeight - from.clientHeight;
  const target = Math.max(0, to.scrollHeight - to.clientHeight);
  if (top <= 0 || !target) return 0;
  if (top >= end - 1) return target;
  return a.counterpart(top + from.clientHeight / 2, b) - to.clientHeight / 2;
}

function connectors(first: Pane, second: Pane): Drawing {
  const visible: Connector[] = [];
  const folds: FoldLink[] = [];
  const height = first.element.offsetHeight || first.element.getBoundingClientRect().height;
  // Only consider endpoints in either viewport, even if unsynced panes are thousands of changes apart.
  const blocks = new Set<Block>();
  for (const { element, layout } of [first, second]) {
    const top = layout.rowAt(element.scrollTop);
    const end = layout.rowAt(element.scrollTop + height) + 1;
    for (const section of layout.intersecting(top, end)) blocks.add(section.block);
  }
  for (const { change: index, tone, fold } of blocks) {
    if (index !== undefined && tone) {
      visible.push({ index, left: span(first, index), right: span(second, index), tone });
    } else if (fold) {
      folds.push({ id: fold.id, left: middle(first, fold.id), right: middle(second, fold.id) });
    }
  }
  return { height, visible, folds };
}

function linkPanes(first: Pane, second: Pane, synced: boolean, render: (value: Drawing) => void) {
  const a = first.element;
  const b = second.element;
  let frame = 0;
  const expected = new Map<HTMLElement, [number, number]>();
  const draw = () => render(connectors(first, second));
  const scroll = (event: Event) => {
    const source = event.currentTarget as HTMLElement;
    const target = source === a ? b : a;
    const last = expected.get(source);
    const { scrollTop, scrollLeft } = source;
    if (!isLocalScroll(source) && synced && (last?.[0] !== scrollTop || last[1] !== scrollLeft)) {
      target.scrollTop = source === a ? counterpart(first, second) : counterpart(second, first);
      target.scrollLeft = scrollLeft;
      expected.set(target, [target.scrollTop, target.scrollLeft]);
    }
    expected.delete(source);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  };
  const observer = new ResizeObserver(draw);
  for (const pane of [a, b]) {
    pane.addEventListener('scroll', scroll, { passive: true });
    observer.observe(pane);
    if (pane.firstElementChild) observer.observe(pane.firstElementChild);
  }
  draw();
  return () => {
    a.removeEventListener('scroll', scroll);
    b.removeEventListener('scroll', scroll);
    cancelAnimationFrame(frame);
    observer.disconnect();
  };
}

export function DiffBridge(props: Props) {
  const { left, right, changes, synced, selection, active } = props;
  const [{ height, visible, folds }, setDrawing] = useState<Drawing>({ height: 1, visible: [], folds: [] });
  useLayoutEffect(() => {
    const a = left.element.current;
    const b = right.element.current;
    if (a && b) return linkPanes({ element: a, layout: left.layout }, { element: b, layout: right.layout },
      synced, setDrawing);
  }, [left.element, left.layout, right.element, right.layout, synced]);
  return <div className="git-diff-bridge">
    <svg aria-hidden="true" width="100%" height="100%" viewBox={'0 0 100 ' + Math.max(1, height)}
      preserveAspectRatio="none">
      {visible.map(item => <path key={item.index} data-tone={item.tone} data-current={active === item.index}
        d={curve(item)} />)}
      {folds.map(({ id, left, right }) => {
        const d = 'M0 ' + left + ' C50 ' + left + ' 50 ' + right + ' 100 ' + right;
        return <g key={id}>
          {props.expand && <path className="git-diff-fold-target" data-link={id} vectorEffect="non-scaling-stroke"
            d={d} onClick={event => props.expand?.(id, event.shiftKey || event.ctrlKey || event.metaKey)} />}
          <path className="git-diff-fold-link" vectorEffect="non-scaling-stroke" d={d} />
        </g>;
      })}
    </svg>
    {selection && visible.map(item => <span key={item.index}
      style={{ top: selectionTop(item) }}>
      <ChangeCheck block={changes[item.index]} selection={selection} />
    </span>)}
  </div>;
}

function selectionTop({ tone, left, right }: Connector) {
  if (tone === 'deleted') return left.top;
  if (tone === 'inserted') return right.top;
  return (left.top + right.top) / 2;
}
