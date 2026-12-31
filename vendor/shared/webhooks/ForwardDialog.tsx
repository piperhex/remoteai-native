import { Button, Input, Modal, Spin, type InputRef } from 'antd';
import { Check, Search } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { t } from '../localization/browserClient';
import type { MessageKey } from '../localization/messages';
import { Problem } from './Common';
import { ForwardProject } from './ForwardProject';
import { TargetPicker } from './TargetPicker';
import { failure, type Conversation, type Destination, type InboxHeader, type WebhookApi } from './protocol';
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

function groupDefaults(manager: Manager, entries: InboxHeader[]) {
  const first = entries[0];
  const pending = entries.find(item => item.forwardDeviceId && !item.threadId)?.forwardDeviceId;
  const pinned = entries.length === 1 && !!pending;
  const commonDevice = entries.every(item => item.deviceId === first.deviceId);
  const deviceId = pinned ? pending : (commonDevice ? first.deviceId : '');
  const cwd = manager.project(first) ?? '';
  const sameProject = deviceId === first.deviceId && entries.every(item => (manager.project(item) ?? '') === cwd);
  return { deviceId, cwd: sameProject ? cwd : '', sameProject, pending, pinned };
}

function useForwardTarget(manager: Manager, entries: InboxHeader[]) {
  const { busy, snapshot } = manager;
  // Keep explicit choices on refresh. Follow a changed default project only until the user picks one.
  const [explicit] = useState(!!snapshot?.forwardTargets);
  const initial = groupDefaults(manager, entries);
  const { sameProject, pending, pinned } = initial;
  const [choice, setChoice] = useState<{ deviceId: string; cwd?: string }>({ deviceId: initial.deviceId });
  const { deviceId } = choice;
  const defaultCwd = deviceId === initial.deviceId ? initial.cwd : '';
  const cwd = choice.cwd ?? defaultCwd;
  const host = manager.host(deviceId);
  const available = !!host?.connected && (!cwd || host.projects);
  const current = new Map(snapshot?.messages.map(item => [item.id, item]));
  const changed = manager.error === 'client.webhooks.batchChanged' || entries.some(item => {
    const latest = current.get(item.id);
    return latest?.handled !== item.handled || latest.threadId !== item.threadId
      || latest.forwardDeviceId !== item.forwardDeviceId;
  });
  const incompatible = !explicit && !sameProject;
  const locked = busy || changed || incompatible;
  const selectComputer = (target: Destination) => {
    if (!target.deviceId || target.deviceId === deviceId) return;
    manager.clearError();
    setChoice({ deviceId: target.deviceId });
  };
  const selectProject = (value: string) => {
    manager.clearError();
    setChoice({ deviceId, cwd: value });
  };
  return { explicit, incompatible, changed, deviceId, host, cwd, available, locked, pending, pinned,
    allowEmpty: explicit || !defaultCwd, selectComputer, selectProject };
}

interface ForwardProps { manager: Manager; entries: InboxHeader[]; append: boolean; palette: CSSProperties }

function DestinationFields({ manager, append, target }: Pick<ForwardProps, 'manager' | 'append'> & {
  target: ReturnType<typeof useForwardTarget>;
}) {
  const { explicit, deviceId, cwd, host, locked, incompatible } = target;
  const projectDevice = host?.projects && (explicit || !append) ? deviceId : undefined;
  if (incompatible) return <Problem issue="client.webhooks.batchLegacy" />;
  return <div className={form.destination}>
    <div className={form.targets}>
      <TargetPicker computers={manager.snapshot?.computers ?? []} value={{ deviceId }} forwarding
        disabled={locked || !explicit || target.pinned} onSelect={target.selectComputer} />
      <ForwardProject key={projectDevice ?? 'unavailable'} client={manager.client} deviceId={projectDevice}
        cwd={cwd} append={append} disabled={locked} allowEmpty={target.allowEmpty}
        onChange={target.selectProject} />
    </div>
    {cwd && <code>{cwd}</code>}
    {!explicit && <p className={styles.hint}>{t('client.webhooks.forwardLegacy')}</p>}
    {!!deviceId && !host?.connected &&
      <Problem issue={explicit ? 'client.webhooks.forwardOffline' : 'client.webhooks.offline'} />}
    {host?.connected && !host.projects && explicit &&
      <p className={styles.hint}>{t('client.webhooks.projectsOffline')}</p>}
    {target.pending && <Problem issue="client.webhooks.forwardPending" />}
  </div>;
}

function SelectedMessages({ entries }: { entries: InboxHeader[] }) {
  const label = (item: InboxHeader) => item.title || item.source;
  if (entries.length === 1) return <strong>{label(entries[0])}</strong>;
  return <details className={form.selection}>
    <summary>{t('client.webhooks.selectedCount', { count: entries.length })}</summary>
    <ol>{entries.map(item => <li key={item.id}>{label(item)}</li>)}</ol>
  </details>;
}

export function ForwardDialog({ manager, entries, append, palette }: ForwardProps) {
  const { busy, error, client } = manager;
  const target = useForwardTarget(manager, entries);
  const { explicit, deviceId, cwd, available, locked, changed } = target;
  const issue = changed ? 'client.webhooks.batchChanged' : error;
  const problem = useRef<HTMLDivElement>(null);
  const [threadId, selectThread] = useState('');
  useLayoutEffect(() => { selectThread(''); }, [deviceId, cwd, available]);
  useLayoutEffect(() => {
    if (error === 'client.webhooks.projectMismatch') selectThread('');
  }, [error]);
  // Disabling the submit button can leave keyboard focus outside the dialog after a failed read.
  useLayoutEffect(() => {
    if (issue && !busy) problem.current?.focus();
  }, [issue, busy]);
  const valid = (!append || !!threadId) && available && !locked;
  const compose = () => {
    if (!valid) return;
    void manager.compose({ deviceId, cwd, threadId: append ? threadId : undefined,
      entries: entries.map(({ id, handled }) => ({ id, handled })) });
  };
  const action = t('client.webhooks.addToDraft');
  return <Modal open centered width={580} title={t(append ? 'client.webhooks.append' : 'client.webhooks.createChat')}
    onCancel={() => manager.open()} okText={action} cancelText={t('client.webhooks.cancel')}
    confirmLoading={busy} okButtonProps={{ disabled: !valid, 'aria-label': action }}
    onOk={compose} closable={!busy} maskClosable={false}
    cancelButtonProps={{ disabled: busy }} keyboard={!busy}>
    <div style={palette} className={styles.dialog}>
      <SelectedMessages entries={entries} />
      <DestinationFields manager={manager} append={append} target={target} />
      {append && available && <ConversationPicker key={deviceId + cwd} client={client} entryId={entries[0].id}
        deviceId={explicit ? deviceId : undefined} cwd={cwd} value={threadId}
        onSelect={id => { manager.clearError(); selectThread(id); }} disabled={locked} />}
      <div className={styles.hint}>
        <p>{t('client.webhooks.draftHint')}</p>
        <p>{t('client.webhooks.draftAccess')}</p>
      </div>
      {issue && <div ref={problem} tabIndex={-1}><Problem issue={issue} /></div>}
    </div>
  </Modal>;
}
