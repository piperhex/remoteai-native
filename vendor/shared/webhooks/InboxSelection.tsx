import { useEffect, useMemo } from 'react';
import { Button, Checkbox } from 'antd';
import { MessageSquarePlus, MessagesSquare } from 'lucide-react';
import { t } from '../localization/browserClient';
import type { InboxEntry } from './protocol';
import type { Manager } from './useWebhooks';
import styles from './selection.module.less';

export function ConversationActions({ disabled, onOpen }: { disabled: boolean; onOpen: (append: boolean) => void }) {
  return <>
    <Button type="primary" icon={<MessageSquarePlus size="1.15em" />} disabled={disabled}
      onClick={() => onOpen(false)}>{t('client.webhooks.createChat')}</Button>
    <Button icon={<MessagesSquare size="1.15em" />} disabled={disabled}
      onClick={() => onOpen(true)}>{t('client.webhooks.append')}</Button>
  </>;
}

export function useInboxSelection(manager: Manager, messages: InboxEntry[]) {
  const { batch, setBatch } = manager;
  const selected = useMemo(() => batch ? messages.filter(item => batch.get(item.id) === item.handled) : [],
    [batch, messages]);
  const pending = useMemo(() => messages.filter(item => !item.handled), [messages]);
  const count = selected.filter(item => !item.handled).length;
  const allPending = pending.length > 0 && count === pending.length;
  // Pin the selected IDs and their status. A push can invalidate a selection but must never expand it.
  useEffect(() => {
    if (batch && !messages.length) setBatch(undefined);
    else if (batch && batch.size !== selected.length) setBatch(new Map(selected.map(item => [item.id, item.handled])));
  }, [batch, messages, selected, setBatch]);
  const toggle = (item: InboxEntry) => {
    const next = new Map(batch);
    if (!next.delete(item.id)) next.set(item.id, item.handled);
    setBatch(next);
  };
  const togglePending = () => {
    setBatch(allPending ? new Map() : new Map(pending.map(item => [item.id, item.handled])));
  };
  const open = (append: boolean) => {
    if (!selected.length) return;
    const entries = [...selected].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    manager.open({ kind: 'forward', entries, append });
  };
  return { toggle, togglePending, allPending, pending: pending.length, count, total: selected.length, open };
}

type Selection = ReturnType<typeof useInboxSelection>;

export function SelectionSummary({ selection, reveal }: { selection: Selection; reveal: () => void }) {
  return <div className={styles.summary}>
    <Checkbox checked={selection.allPending} disabled={!selection.pending}
      indeterminate={selection.count > 0 && !selection.allPending}
      onChange={() => { selection.togglePending(); if (!selection.allPending) reveal(); }}>
      {t('client.webhooks.selectPending')}
    </Checkbox>
    <span role="status">{t('client.webhooks.selectedCount', { count: selection.total })}</span>
  </div>;
}

export function SelectionFooter({ selection, busy }: { selection: Selection; busy: boolean }) {
  return <div className={styles.footer}>
    <ConversationActions disabled={busy || !selection.total} onOpen={selection.open} />
  </div>;
}
