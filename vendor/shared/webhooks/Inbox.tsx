import { useEffect, useState } from 'react';
import { Button, Input, Segmented, Spin } from 'antd';
import { CheckCheck, Inbox as InboxIcon, ListChecks, RotateCcw, Search, Trash2 } from 'lucide-react';
import { t } from '../localization/browserClient';
import type { MessageKey } from '../localization/messages';
import { Back, Center, CopyButton, formatTime, Problem } from './Common';
import { MessageBody } from './MessageBody';
import { ConversationActions, SelectionFooter, SelectionSummary, useInboxSelection } from './InboxSelection';
import { WebhookSidebar } from './WebhookSidebar';
import { INBOX_QUERY_LIMIT, inboxHeader } from './inboxStore';
import { InboxRows, Pager } from './InboxRows';
import { useInboxPage } from './useInboxPage';
import { failure, type InboxEntry, type InboxHeader, type InboxStatus } from './protocol';
import type { Manager } from './useWebhooks';
import styles from './webhooks.module.less';
import multi from './selection.module.less';

function Message({ item, manager }: { item: InboxHeader; manager: Manager }) {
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
  const canCompose = loaded && available && !busy;
  const action = item.handled ? 'reopen' : 'resolve';
  const compose = (append: boolean) => { if (canCompose) open({ kind: 'forward', entries: [item], append }); };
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
    {!manager.batch && <div className={styles.actions}>
      {threadId ? <div className={styles.sent}>
        <CheckCheck size="1.2em" />{t('client.webhooks.sent')}
        <Button disabled={!computer?.connected || busy} onClick={() => manager.openThread(item.deviceId, threadId)}>
          {t('client.webhooks.read')}
        </Button>
        <CopyButton label={t('client.webhooks.copyThread')} value={threadId} compact />
      </div> : <ConversationActions disabled={!canCompose} onOpen={compose} />}
      <Button disabled={busy} icon={item.handled ? <RotateCcw size="1.15em" /> : <CheckCheck size="1.15em" />}
        onClick={() => void edit(action, item.id)}>
        {t(item.handled ? 'client.webhooks.reopen' : 'client.webhooks.resolve')}
      </Button>
      <Button type="text" danger aria-label={t('client.webhooks.delete')} title={t('client.webhooks.delete')}
        icon={<Trash2 size="1.15em" />} disabled={busy} onClick={() => open({ kind: 'remove', entry: item })} />
    </div>}
    {!available && <p className={styles.hint}>{t('client.webhooks.offline')}</p>}
  </article>;
}

function Summary({ messages }: { messages: InboxStatus[] }) {
  const pending = messages.filter(item => !item.handled).length;
  return <Center icon={<InboxIcon />} title={t('client.webhooks.referenceName', { count: messages.length })}>
    <div className={styles.summary}>
      <span className={styles.badge} data-enabled={!!pending}>{t('client.webhooks.pending')} {pending}</span>
      <span className={styles.badge}>{t('client.webhooks.handled')} {messages.length - pending}</span>
    </div>
  </Center>;
}

export function Inbox({ messages, manager }: { messages: InboxStatus[]; manager: Manager }) {
  const { batch, setBatch, client, select } = manager;
  const selection = useInboxSelection(manager, messages);
  const data = useInboxPage(client, messages);
  // Only a deliberate click can open a body. Keep that selection stable across pushes and status changes.
  const [chosen, setChosen] = useState<InboxHeader>();
  const current = manager.selected && messages.find(item => item.id === manager.selected);
  const selected = current && chosen?.id === current.id ? inboxHeader(chosen, current) : undefined;
  const search = t('client.webhooks.search');
  if (!messages.length) return <Center icon={<InboxIcon />} title={t('client.webhooks.empty')}>
    <p>{t('client.webhooks.emptyHint')}</p>
    <Button onClick={() => manager.changeTab('hooks', manager.snapshot?.hooks[0]?.id)}>
      {t('client.webhooks.view')}
    </Button>
  </Center>;
  return <div className={styles.split} data-detail={!!selected}>
    <WebhookSidebar mobile={manager.mobile}>
      <div className={styles.filters}>
        <div className={multi.search}>
          <Input allowClear prefix={<Search size="1.15em" />} placeholder={search} aria-label={search}
            value={data.query} maxLength={INBOX_QUERY_LIMIT}
            onChange={event => { select(undefined); data.search(event.target.value); }} />
          <Button icon={!batch && <ListChecks size="1.2em" />} disabled={manager.busy}
            aria-label={t(batch ? 'client.webhooks.cancel' : 'client.webhooks.batch')}
            onClick={() => { select(undefined); setBatch(batch ? undefined : new Map()); }}>
            {t(batch ? 'client.webhooks.cancel' : 'client.webhooks.batch')}
          </Button>
        </div>
        <Segmented block value={data.filter} onChange={value => { select(undefined); data.show(value); }}
          aria-label={t('client.webhooks.filter')}
          options={[{ label: t('client.webhooks.all'), value: 'all' },
            { label: t('client.webhooks.pending'), value: 'pending' },
            { label: t('client.webhooks.handled'), value: 'handled' }]} />
        {batch && <SelectionSummary selection={selection} reveal={() => {
          data.search('');
          if (data.filter === 'handled') data.show('all');
        }} />}
      </div>
      <InboxRows data={data} selected={selected?.id} batch={batch} select={item => {
        if (batch) return selection.toggle(item);
        setChosen(item);
        select(item.id);
      }} />
      <Pager data={data} change={page => { select(undefined); data.goTo(page); }} />
      {batch && <SelectionFooter selection={selection} busy={manager.busy} />}
    </WebhookSidebar>
    {selected ? <Message key={selected.id} item={selected} manager={manager} />
      : !manager.mobile && <Summary messages={messages} />}
  </div>;
}
