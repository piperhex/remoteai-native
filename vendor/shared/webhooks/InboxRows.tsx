import { useLayoutEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Button, Checkbox, Spin, theme } from 'antd';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useVirtualList } from '../layout/useVirtualList';
import { t } from '../localization/browserClient';
import { formatTime, Problem } from './Common';
import { INBOX_PAGE_SIZE } from './inboxStore';
import type { InboxHeader } from './protocol';
import type { useInboxPage } from './useInboxPage';
import styles from './webhooks.module.less';
import multi from './selection.module.less';

type Page = ReturnType<typeof useInboxPage>;

interface RowsProps {
  data: Page;
  selected?: string;
  batch?: Map<string, boolean>;
  select(item: InboxHeader): void;
}

function Row({ item, selected, checked, select }: {
  item: InboxHeader; selected: boolean; checked?: boolean; select: () => void;
}) {
  const content = <>
    <span className={styles.rowMeta}>
      {!item.handled && <span className={styles.dot} aria-label={t('client.webhooks.pending')} />}
      {item.title && <span>{item.source}</span>}
      <time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time>
    </span>
    <strong>{item.title || item.source}</strong>
  </>;
  if (checked !== undefined) return <Checkbox className={multi.choice} checked={checked} onChange={select}>
    <span className={styles.row}>{content}</span>
  </Checkbox>;
  return <button type="button" className={styles.row} aria-current={selected} onClick={select}>{content}</button>;
}

function VirtualRows({ data, selected, batch, select }: RowsProps) {
  const { rows, page, total } = data;
  const { token } = theme.useToken();
  const keys = useMemo(() => rows.map(row => row.id), [rows]);
  const list = useVirtualList(keys, token.fontSize, 36 + token.fontSize * 3, 3);
  const [target, focus] = useState<number>();
  useLayoutEffect(() => {
    if (target === undefined) return;
    const row = list.content.current?.children[target - list.start];
    row?.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true });
    focus(undefined);
  }, [target, list.content, list.start]);
  const move = (event: KeyboardEvent, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: rows.length - 1 }[event.key];
    if (next === undefined || next < 0 || next >= rows.length) return;
    event.preventDefault();
    list.reveal(next);
    focus(next);
  };
  return <div className={styles.rows} ref={list.viewport} role="list" aria-label={t('client.webhooks.inbox')}
    onScroll={event => list.scroll(event.currentTarget.scrollTop)}>
    <div style={{ height: list.total, position: 'relative' }}>
      <div ref={list.content} style={{ position: 'absolute', top: list.before, width: '100%' }}>
        {rows.slice(list.start, list.end).map((item, offset) => {
          const index = list.start + offset;
          return <div key={item.id} role="listitem" aria-setsize={total}
            aria-posinset={page * INBOX_PAGE_SIZE + index + 1} onKeyDown={event => move(event, index)}>
            <Row item={item} selected={selected === item.id} checked={batch && batch.get(item.id) === item.handled}
              select={() => select(item)} />
          </div>;
        })}
      </div>
    </div>
  </div>;
}

export function InboxRows(props: RowsProps) {
  const { issue, loading, rows, page, filter, query } = props.data;
  if (issue) return <div className={styles.rows}><Problem issue={issue} /></div>;
  if (loading) return <div className={styles.loading} role="status"><Spin delay={150} /></div>;
  if (!rows.length) return <div className={styles.rows}>
    <p className={styles.noResults}>{t('client.webhooks.noResults')}</p>
  </div>;
  return <VirtualRows key={JSON.stringify([page, filter, query])} {...props} />;
}

export function Pager({ data: { page, count }, change }: { data: Page; change(page: number): void }) {
  if (count <= 1) return null;
  return <div className={styles.pager}>
    <Button type="text" aria-label={t('client.mobile.previousPage')} disabled={!page}
      icon={<ChevronLeft size="1.25em" />} onClick={() => change(page - 1)} />
    <span aria-live="polite">{page + 1} / {count}</span>
    <Button type="text" aria-label={t('client.mobile.nextPage')} disabled={page + 1 >= count}
      icon={<ChevronRight size="1.25em" />} onClick={() => change(page + 1)} />
  </div>;
}
