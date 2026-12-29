import { useLayoutEffect, useState, type RefObject } from 'react';
import type { Block, Tone } from './model';
import { isFoldScroll } from './position';
import { ChangeCheck, type LineSelection } from './DiffLines';

type ElementRef = RefObject<HTMLDivElement>;
interface Span { top: number; bottom: number }
interface Connector { index: number; left: Span; right: Span; tone: Tone }
interface FoldLink { id: number; left: number; right: number }
interface Drawing { height: number; visible: Connector[]; folds: FoldLink[] }
interface Pane { element: HTMLElement; spans: Span[]; folds: { id: number; top: number }[] }
interface Props {
  left: ElementRef;
  right: ElementRef;
  changes: Block[];
  selection?: LineSelection;
  synced: boolean;
  active: number;
  limit: number;
  expand?: (id: number, fully: boolean) => void;
}

function measure(element: HTMLElement) {
  // Layout coordinates are independent of the dialog's entrance transform and the current scroll.
  return Array.from(element.querySelectorAll<HTMLElement>('[data-change]'), node => {
    const top = node.offsetTop;
    return { top, bottom: top + node.offsetHeight };
  });
}

function measureGaps(element: HTMLElement) {
  return Array.from(element.querySelectorAll<HTMLElement>('[data-fold]'), row => ({
    id: Number(row.dataset.fold), top: row.offsetTop + row.offsetHeight / 2,
  }));
}

function foldLinks(a: Pane, b: Pane, height: number) {
  const folds: FoldLink[] = [];
  for (let index = 0; index < Math.min(a.folds.length, b.folds.length); index++) {
    const { id, top } = a.folds[index];
    const left = top - a.element.scrollTop;
    const right = b.folds[index].top - b.element.scrollTop;
    if (Math.max(left, right) < 0) continue;
    if (Math.min(left, right) > height) break;
    folds.push({ id, left, right });
  }
  return folds;
}

function shift(area: Span, offset: number) {
  return { top: area.top - offset, bottom: area.bottom - offset };
}

function curve({ left, right }: Connector) {
  return 'M0 ' + left.top + ' C40 ' + left.top + ' 60 ' + right.top + ' 100 ' + right.top
    + ' V' + right.bottom + ' C60 ' + right.bottom + ' 40 ' + left.bottom + ' 0 ' + left.bottom + ' Z';
}

/** Interpolate at matching change boundaries so an insertion doesn't offset the rest of the file. */
function counterpart({ element: from, spans: a }: Pane, { element: to, spans: b }: Pane) {
  const top = from.scrollTop;
  const end = from.scrollHeight - from.clientHeight;
  const target = Math.max(0, to.scrollHeight - to.clientHeight);
  if (top <= 0 || !target) return 0;
  if (top >= end - 1) return target;
  const middle = from.clientHeight / 2;
  let x = 0;
  let y = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const nextX = a[i].top - middle;
    const nextY = b[i].top - middle;
    if (nextX <= x || nextY <= y) continue;
    if (nextX >= end || nextY >= target) break;
    if (nextX >= top) return y + (nextY - y) * (top - x) / (nextX - x);
    x = nextX;
    y = nextY;
  }
  return y + (target - y) * (top - x) / (end - x);
}

function connectors(first: Pane, second: Pane, changes: Block[]): Drawing {
  const { element: a } = first;
  const { element: b } = second;
  const visible: Connector[] = [];
  const height = a.offsetHeight;
  for (let index = 0; index < Math.min(first.spans.length, second.spans.length); index++) {
    const left = shift(first.spans[index], a.scrollTop);
    const right = shift(second.spans[index], b.scrollTop);
    if (Math.max(left.bottom, right.bottom) < 0) continue;
    if (Math.min(left.top, right.top) > height) break;
    const tone = changes[index]?.tone;
    if (tone) visible.push({ index, left, right, tone });
  }
  return { height, visible, folds: foldLinks(first, second, height) };
}

function linkPanes(a: HTMLElement, b: HTMLElement, props: Pick<Props, 'synced' | 'changes'>,
  render: (value: Drawing) => void) {
  const first: Pane = { element: a, spans: [], folds: [] };
  const second: Pane = { element: b, spans: [], folds: [] };
  let frame = 0;
  const expected = new Map<HTMLElement, [number, number]>();
  const draw = () => render(connectors(first, second, props.changes));
  const resize = () => {
    first.spans = measure(a);
    second.spans = measure(b);
    first.folds = measureGaps(a);
    second.folds = measureGaps(b);
    draw();
  };
  const scroll = (event: Event) => {
    const source = event.currentTarget as HTMLElement;
    const target = source === a ? b : a;
    const last = expected.get(source);
    const { scrollTop, scrollLeft } = source;
    if (!isFoldScroll(source) && props.synced && (last?.[0] !== scrollTop || last[1] !== scrollLeft)) {
      target.scrollTop = source === a ? counterpart(first, second) : counterpart(second, first);
      target.scrollLeft = scrollLeft;
      expected.set(target, [target.scrollTop, target.scrollLeft]);
    }
    expected.delete(source);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  };
  const observer = new ResizeObserver(resize);
  for (const pane of [a, b]) {
    pane.addEventListener('scroll', scroll, { passive: true });
    observer.observe(pane);
    if (pane.firstElementChild) observer.observe(pane.firstElementChild);
  }
  resize();
  return () => {
    a.removeEventListener('scroll', scroll);
    b.removeEventListener('scroll', scroll);
    cancelAnimationFrame(frame);
    observer.disconnect();
  };
}

export function DiffBridge(props: Props) {
  const { left, right, changes, synced, limit, selection, active } = props;
  const [{ height, visible, folds }, setDrawing] = useState<Drawing>({ height: 1, visible: [], folds: [] });
  useLayoutEffect(() => {
    if (left.current && right.current) return linkPanes(left.current, right.current, { changes, synced }, setDrawing);
  }, [left, right, changes, synced, limit]);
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
