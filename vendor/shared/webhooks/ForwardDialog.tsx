import { Button, Input, Modal, Spin, type InputRef } from 'antd';
import { Check, Search } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { t } from '../localization/browserClient';
import type { MessageKey } from '../localization/messages';
import { Problem } from './Common';
import { ForwardProject } from './ForwardProject';
import { TargetPicker } from './TargetPicker';
import { failure, type Conversation, type Destination, type InboxEntry, type WebhookApi } from './protocol';
import type { Manager } from './useWebhooks';
import styles from './webhooks.module.less';
import form from './forward.module.less';

interface PickerProps {
  client: WebhookApi;
  entryId: string;
  deviceId?: string;
  cwd: string;
  onSelect: (id: string) => void;
  value: string;
  disabled: boolean;
}

function ConversationPicker({ client, entryId, deviceId, cwd, onSelect, value, disabled }: PickerProps) {
  const input = useRef<InputRef>(null);
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<Conversation[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [more, setMore] = useState<string>();
  const [error, setError] = useState<MessageKey>();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  // A project change can remove the focused conversation. Keep Escape and Tab inside the dialog.
  useLayoutEffect(() => {
    if (document.activeElement === document.body) input.current?.focus();
  }, []);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(undefined);
    const timer = window.setTimeout(() => {
      const target = deviceId ? { deviceId, cwd } : undefined;
      void client.conversations(entryId, search.trim(), cursor, target).then(page => {
        if (!current) return;
        setItems(previous => {
          if (!cursor) return page.conversations;
          const ids = new Set(previous.map(item => item.threadId));
          return [...previous, ...page.conversations.filter(item => !ids.has(item.threadId))];
        });
        setMore(page.nextCursor && page.nextCursor !== cursor ? page.nextCursor : undefined);
      }).catch(cause => { if (current) setError(failure(cause)); })
        .finally(() => { if (current) setLoading(false); });
    }, cursor || !search ? 0 : 300);
    return () => { current = false; window.clearTimeout(timer); };
  }, [client, entryId, deviceId, cwd, search, cursor, attempt]);

  const label = t('client.webhooks.searchThread');
  return <div className={styles.field}>
    <strong>{t('client.webhooks.chooseThread')}</strong>
    <Input ref={input} prefix={<Search size="1.1em" />} placeholder={label} aria-label={label} allowClear
      value={search} disabled={disabled} maxLength={120} onChange={event => {
        setCursor(undefined); setMore(undefined); setItems([]); onSelect(''); setSearch(event.target.value);
      }} />
    <div className={styles.conversations} aria-busy={loading}>
      {items.map(item => <button key={item.threadId} type="button" aria-pressed={item.threadId === value}
        className={styles.conversation} disabled={disabled} onClick={() => onSelect(item.threadId)}>
        <span>
          <strong>{item.name || t('client.webhooks.untitled')}</strong>
          <small>{item.cwd ? `${item.cwd} · ${item.threadId}` : item.threadId}</small>
        </span>
        {value === item.threadId && <Check size="1.15em" />}
      </button>)}
      {loading && <Spin size="small" />}
      {error && <Problem issue={error} />}
      {!loading && !error && !items.length && <p>{t('client.webhooks.noThreads')}</p>}
      {(more || error) && !loading && <Button type="link" disabled={disabled}
        onClick={() => error ? setAttempt(previous => previous + 1) : setCursor(more)}>
        {t(error ? 'client.webhooks.refresh' : 'client.webhooks.more')}</Button>}
    </div>
  </div>;
}

function useForwardTarget(manager: Manager, entry: InboxEntry) {
  const { busy, error, snapshot } = manager;
  // Keep the request contract stable across background refreshes. A chosen PC
  // must never be silently dropped if a server loses support while editing.
  const [explicit] = useState(!!snapshot?.forwardTargets);
  const current = snapshot?.messages.find(item => item.id === entry.id);
  const pending = current?.forwardDeviceId;
  const [choice, setChoice] = useState<{ deviceId: string; cwd?: string }>({
    deviceId: pending ?? entry.deviceId,
  });
  const deviceId = pending ?? choice.deviceId;
  const host = manager.host(deviceId);
  const defaultCwd = deviceId === entry.deviceId ? manager.project(entry) : undefined;
  const cwd = (choice.deviceId === deviceId ? choice.cwd : undefined) ?? defaultCwd ?? '';
  const available = !!host?.connected && (!cwd || host.projects);
  const sent = current?.threadId;
  const uncertain = error === 'client.webhooks.unknown';
  const locked = busy || !current || !!sent || uncertain || deviceId !== choice.deviceId;
  const selectComputer = (target: Destination) => {
    if (!target.deviceId || target.deviceId === deviceId) return;
    manager.clearError();
    setChoice({ deviceId: target.deviceId });
  };
  const selectProject = (value: string) => {
    manager.clearError();
    setChoice({ deviceId, cwd: value });
  };
  return { explicit, current, pending, deviceId, host, defaultCwd, cwd, available, sent, uncertain, locked,
    selectComputer, selectProject };
}

interface ForwardProps { manager: Manager; entry: InboxEntry; append: boolean; palette: CSSProperties }

function DestinationFields({ manager, append, target }: Pick<ForwardProps, 'manager' | 'append'> & {
  target: ReturnType<typeof useForwardTarget>;
}) {
  const { explicit, deviceId, cwd, host, defaultCwd, locked, pending, sent, uncertain } = target;
  const lockDevice = locked || !explicit || !!pending;
  const projectDevice = host?.projects && (explicit || !append) ? deviceId : undefined;
  return <div className={form.destination}>
    <div className={form.targets}>
      <TargetPicker computers={manager.snapshot?.computers ?? []} value={{ deviceId }} forwarding
        disabled={lockDevice} onSelect={target.selectComputer} />
      <ForwardProject key={projectDevice ?? 'unavailable'} client={manager.client} deviceId={projectDevice}
        cwd={cwd} append={append} disabled={locked} allowEmpty={explicit || !defaultCwd}
        onChange={target.selectProject} />
    </div>
    {cwd && <code>{cwd}</code>}
    <p className={styles.hint}>{t(explicit ? 'client.webhooks.forwardScope' : 'client.webhooks.forwardLegacy')}</p>
    {!host?.connected && !sent &&
      <Problem issue={lockDevice ? 'client.webhooks.offline' : 'client.webhooks.forwardOffline'} />}
    {host?.connected && !host.projects && explicit &&
      <p className={styles.hint}>{t('client.webhooks.projectsOffline')}</p>}
    {pending && !sent && !manager.busy && !uncertain && <Problem issue="client.webhooks.forwardPending" />}
  </div>;
}

export function ForwardDialog({ manager, entry, append, palette }: ForwardProps) {
  const [message, setMessage] = useState(entry.message);
  const { busy, error, client } = manager;
  const target = useForwardTarget(manager, entry);
  const { explicit, deviceId, cwd, available, current, sent, locked } = target;
  const [threadId, selectThread] = useState('');
  useLayoutEffect(() => { selectThread(''); }, [deviceId, cwd, available]);
  useLayoutEffect(() => {
    if (error === 'client.webhooks.projectMismatch') selectThread('');
  }, [error]);
  const valid = !!message.trim() && (!append || !!threadId) && available && !locked;
  const send = () => {
    if (!valid) return;
    const draft = { id: entry.id, message, ...(append ? { threadId } : {}) };
    void manager.forward(explicit ? { ...draft, deviceId, cwd } : { ...draft, cwd: append ? undefined : cwd });
  };
  return <Modal open centered width={580} title={t(append ? 'client.webhooks.append' : 'client.webhooks.createChat')}
    onCancel={() => manager.open()} okText={t('client.webhooks.send')} cancelText={t('client.webhooks.cancel')}
    confirmLoading={busy} okButtonProps={{ disabled: !valid, 'aria-label': t('client.webhooks.send') }}
    onOk={send} closable={!busy} maskClosable={false}
    cancelButtonProps={{ disabled: busy }} keyboard={!busy}>
    <div style={palette} className={styles.dialog}>
      <DestinationFields manager={manager} append={append} target={target} />
      {sent && <p role="status">{t('client.webhooks.sent')}</p>}
      {!sent && append && available && <ConversationPicker key={deviceId + cwd} client={client} entryId={entry.id}
        deviceId={explicit ? deviceId : undefined} cwd={cwd} value={threadId}
        onSelect={id => { manager.clearError(); selectThread(id); }} disabled={locked} />}
      <label className={styles.field}><strong>{t('client.webhooks.message')}</strong>
        <Input.TextArea rows={append ? 4 : 6} className={styles.editor} value={message} disabled={busy}
          onChange={event => setMessage(event.target.value)} />
      </label>
      <p className={styles.hint}>{t('client.webhooks.review')}</p>
      {!sent && <Problem issue={current ? error : 'client.webhooks.failed'} />}
    </div>
  </Modal>;
}
