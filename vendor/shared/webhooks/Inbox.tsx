import { useEffect, useMemo, useState } from 'react';
import { Button, Input, Segmented, Spin } from 'antd';
import { CheckCheck, Inbox as InboxIcon, MessageSquarePlus, MessagesSquare, RotateCcw, Search, Trash2 } from 'lucide-react';
import { t } from '../localization/browserClient';
import type { MessageKey } from '../localization/messages';
import { Back, Center, CopyButton, formatTime, Problem } from './Common';
import { MessageBody } from './MessageBody';
import { WebhookSidebar } from './WebhookSidebar';
import { failure, type InboxEntry } from './protocol';
import type { Manager } from './useWebhooks';
import styles from './webhooks.module.less';

function Message({ item, manager }: { item: InboxEntry; manager: Manager }) {
  const [loaded, setLoaded] = useState<InboxEntry>();
  const [error, setError] = useState<MessageKey>();
  const [attempt, setAttempt] = useState(0);
  const { client, busy, open, edit } = manager;
  const computer = manager.host(item.deviceId);
  const available = manager.available(item);
  const { threadId } = item;
  useEffect(() => {
    let current = true;
    setError(undefined);
    void client.open(item.id).then(value => { if (current) setLoaded(value); })
      .catch(cause => { if (current) setError(failure(cause)); });
    return () => { current = false; };
  }, [client, item.id, attempt]);
  const canSend = loaded && available && !busy;
  const action = item.handled ? 'reopen' : 'resolve';
  const forward = (append: boolean) => { if (canSend) open({ kind: 'forward', entry: loaded, append }); };
  return <article className={styles.detail} aria-label={item.title || item.source}>
    {!manager.mobile && <Back onBack={() => manager.select(undefined)} />}
    <div className={styles.meta}>
      <strong>{item.source}</strong>
      {computer && <span>{computer.name}</span>}
      <time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time>
      <span className={styles.badge} data-enabled={!item.handled}>
        {t(item.handled ? 'client.webhooks.handled' : 'client.webhooks.pending')}
      </span>
    </div>
    {item.title && <h2>{item.title}</h2>}
    {error && <><Problem issue={error} />
      <Button onClick={() => setAttempt(value => value + 1)}>{t('client.webhooks.refresh')}</Button></>}
    {!loaded && !error && <Spin />}
    {loaded && <MessageBody text={loaded.message} />}
    <div className={styles.actions}>
      {threadId ? <div className={styles.sent}>
        <CheckCheck size="1.2em" />{t('client.webhooks.sent')}
        <Button disabled={!computer?.connected || busy} onClick={() => manager.openThread(item.deviceId, threadId)}>
          {t('client.webhooks.read')}
        </Button>
        <CopyButton label={t('client.webhooks.copyThread')} value={threadId} compact />
      </div> : <>
        <Button type="primary" icon={<MessageSquarePlus size="1.15em" />} disabled={!canSend}
          onClick={() => forward(false)}>{t('client.webhooks.createChat')}</Button>
        <Button icon={<MessagesSquare size="1.15em" />} disabled={!canSend}
          onClick={() => forward(true)}>{t('client.webhooks.append')}</Button>
      </>}
      <Button disabled={busy} icon={item.handled ? <RotateCcw size="1.15em" /> : <CheckCheck size="1.15em" />}
        onClick={() => void edit(action, item.id)}>
        {t(item.handled ? 'client.webhooks.reopen' : 'client.webhooks.resolve')}
      </Button>
      <Button type="text" danger aria-label={t('client.webhooks.delete')} title={t('client.webhooks.delete')}
        icon={<Trash2 size="1.15em" />} disabled={busy} onClick={() => open({ kind: 'remove', entry: item })} />
    </div>
    {!available && <p className={styles.hint}>{t('client.webhooks.offline')}</p>}
  </article>;
}

function Row({ item, selected, select }: { item: InboxEntry; selected: boolean; select: () => void }) {
  return <button type="button" className={styles.row} aria-current={selected} onClick={select}>
    <span className={styles.rowMeta}>
      {!item.handled && <span className={styles.dot} aria-label={t('client.webhooks.pending')} />}
      <span>{item.source}</span>
      <time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time>
    </span>
    <strong>{item.title || item.message}</strong>
    {item.title && <span className={styles.preview}>{item.message}</span>}
  </button>;
}

export function Inbox({ messages, manager }: { messages: InboxEntry[]; manager: Manager }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  // A delivery arriving while someone reviews the first item must not replace it under their cursor.
  const [preview, setPreview] = useState(messages[0]?.id);
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return messages.filter(item => {
      if (filter !== 'all' && (filter === 'handled') !== item.handled) return false;
      return [item.source, item.title, item.message].some(text => text.toLowerCase().includes(term));
    });
  }, [filter, messages, query]);
  // Phones only open an explicit selection. Keep its detail visible after marking a filtered item handled.
  const selected = manager.mobile ? messages.find(item => item.id === manager.selected)
    : visible.find(item => item.id === (manager.selected ?? preview)) ?? visible[0];
  useEffect(() => { if (selected) setPreview(selected.id); }, [selected?.id]);
  const search = t('client.webhooks.search');
  if (!messages.length) return <Center icon={<InboxIcon />} title={t('client.webhooks.empty')}>
    <p>{t('client.webhooks.emptyHint')}</p>
    <Button onClick={() => manager.changeTab('hooks', manager.snapshot?.hooks[0]?.id)}>{t('client.webhooks.view')}</Button>
  </Center>;
  return <div className={styles.split} data-detail={!!selected && manager.selected === selected.id}>
    <WebhookSidebar mobile={manager.mobile}>
      <div className={styles.filters}>
        <Input allowClear prefix={<Search size="1.15em" />} placeholder={search} aria-label={search}
          value={query} onChange={event => setQuery(event.target.value)} />
        <Segmented block value={filter} onChange={setFilter} aria-label={t('client.webhooks.filter')}
          options={[{ label: t('client.webhooks.all'), value: 'all' },
            { label: t('client.webhooks.pending'), value: 'pending' },
            { label: t('client.webhooks.handled'), value: 'handled' }]} />
      </div>
      <div className={styles.rows} aria-label={t('client.webhooks.inbox')}>
        {visible.map(item => <Row key={item.id} item={item} selected={selected?.id === item.id}
          select={() => manager.select(item.id)} />)}
        {!visible.length && <p className={styles.noResults}>{t('client.webhooks.noResults')}</p>}
      </div>
    </WebhookSidebar>
    {selected && <Message key={selected.id} item={selected} manager={manager} />}
  </div>;
}
