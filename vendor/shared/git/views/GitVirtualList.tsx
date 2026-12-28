import { theme } from 'antd';
import { useLayoutEffect, useMemo, type ReactNode } from 'react';
import { useGitVirtualList } from './useGitVirtualList';

interface Props<T> {
  items: readonly T[];
  itemKey: (item: T) => string;
  children: (item: T) => ReactNode;
  className?: string;
  role?: 'tree';
  label?: string;
  empty?: ReactNode;
  focusRequest?: { id: string };
}

/** Mount only intersecting rows, measuring natural heights so font scaling and metadata still fit. */
export function GitVirtualList<T>({ items, itemKey, children, className = '', role, label, empty,
  focusRequest }: Props<T>) {
  const { token } = theme.useToken();
  const keys = useMemo(() => items.map(itemKey), [items, itemKey]);
  const list = useGitVirtualList(keys, token.fontSize);
  useLayoutEffect(() => {
    if (!focusRequest) return;
    const index = keys.indexOf(focusRequest.id);
    list.reveal(index);
    if (index < 0) return;
    const frame = requestAnimationFrame(() => {
      const rows = Array.from(list.content.current?.querySelectorAll<HTMLElement>('[data-git-row-key]') ?? []);
      const row = rows.find(item => item.dataset.gitRowKey === focusRequest.id);
      row?.querySelector<HTMLButtonElement>('button[data-git-focus]')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusRequest]);
  return <div ref={list.viewport} className={`git-files git-virtual-list ${className}`} role={role} aria-label={label}
    onScroll={event => list.scroll(event.currentTarget.scrollTop)}>
    {!items.length ? empty : <div style={{ height: list.total, position: 'relative' }}>
      <div ref={list.content} style={{ position: 'absolute', top: list.before, width: '100%' }}>
        {items.slice(list.start, list.end).map((item, index) => <div key={keys[list.start + index]}
          data-git-row-key={keys[list.start + index]} style={{ display: 'flow-root' }}>{children(item)}</div>)}
      </div>
    </div>}
  </div>;
}
