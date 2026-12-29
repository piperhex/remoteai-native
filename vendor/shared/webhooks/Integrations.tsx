import { useState } from 'react';
import { Button } from 'antd';
import { Braces, KeyRound, Monitor, Plus, Power, Trash2, Webhook as HookIcon } from 'lucide-react';
import { t } from '../localization/browserClient';
import { AddressField, Back, Center, CopyButton, formatTime } from './Common';
import { allExamples, availableOperations, requestExample, type ExampleTarget, type Operation } from './examples';
import type { Webhook } from './protocol';
import type { Manager } from './useWebhooks';
import { WebhookSidebar } from './WebhookSidebar';
import styles from './webhooks.module.less';

function Example({ address, connected, target }: { address: string; connected: boolean; target: ExampleTarget }) {
  const { routing } = target;
  const [selected, setSelected] = useState<Operation>('message');
  const operations = availableOperations(routing);
  const current = operations.find(item => item.action === selected) ?? operations[0];
  const code = requestExample(address, current.action, target);
  const listing = current.action === 'device.list';
  return <section className={styles.example}>
    <div className={styles.exampleHeader}>
      <h3><Braces size="1.2em" />{t('client.webhooks.example')}</h3>
      <CopyButton label={t('client.webhooks.copyAll')} value={allExamples(address, target)} />
    </div>
    <div className={styles.options}>
      {operations.map(({ action, label }) => <Button type={current.action === action ? 'primary' : 'default'}
        key={action} aria-pressed={current.action === action} onClick={() => setSelected(action)}>{t(label)}</Button>)}
    </div>
    <p>{t(current.hint)}</p>
    {routing === 'request' && !listing && <p className={styles.hint}>{t('client.webhooks.deviceHint')}</p>}
    {routing !== 'request' && !connected && !listing && current.action !== 'message' &&
      <p className={styles.hint}>{t('client.webhooks.offline')}</p>}
    <div className={styles.script}>
      <div className={styles.scriptHeader}>
        <span>cURL</span>
        <CopyButton label={t('client.webhooks.copyExample')} value={code} />
      </div>
      <pre><code>{code}</code></pre>
    </div>
    <p className={styles.hint}>{t('client.webhooks.keyHint')}</p>
  </section>;
}

function Status({ enabled }: { enabled: boolean }) {
  return <span data-enabled={enabled} className={styles.badge}>
    {t(enabled ? 'client.webhooks.enabled' : 'client.webhooks.disabled')}
  </span>;
}

function Details({ hook, manager }: { hook: Webhook; manager: Manager }) {
  const { enabled, lastUsedAt, id, address } = hook;
  const host = manager.host(hook.deviceId);
  const editable = manager.snapshot?.deviceRouting;
  const target: ExampleTarget = hook.deviceId === null ? { routing: 'request' } : {
    routing: editable ? 'fixed' : 'legacy',
    deviceId: hook.deviceId,
    deviceName: host?.name,
    cwd: hook.defaultCwd,
    requestTargets: !!manager.snapshot?.requestTargets,
  };
  return <article className={styles.detail} aria-label={hook.name}>
    {!manager.mobile && <Back onBack={() => manager.select(undefined)} />}
    <div className={styles.titleRow}>
      <h2>{hook.name}</h2>
      <Status enabled={enabled} />
    </div>
    <p className={styles.hint}>{lastUsedAt ? t('client.webhooks.lastUsed', { time: formatTime(lastUsedAt) })
      : t('client.webhooks.unused')}</p>
    <AddressField address={address} />
    <div className={styles.project}>
      <div>
        <span className={styles.meta}>{t('client.webhooks.target')}
          <strong>{hook.deviceId === null ? t('client.webhooks.byRequest') : host?.name || hook.deviceId}</strong>
        </span>
        {hook.deviceId && <span className={styles.meta}>{t('client.webhooks.defaultProject')}
        {hook.defaultCwd ? <code>{hook.defaultCwd}</code> : <span>{t('client.webhooks.noProject')}</span>}
        </span>}
      </div>
      <Button icon={<Monitor size="1.12em" />} disabled={manager.busy}
        onClick={() => manager.open({ kind: 'project', hook })}>
        {t(editable ? 'client.webhooks.editTarget' : 'client.webhooks.editProject')}
      </Button>
    </div>
    <div className={styles.actions}>
      <Button icon={<Power size="1.12em" />} disabled={manager.busy}
        onClick={() => void manager.edit(enabled ? 'disable' : 'enable', id)}>
        {t(enabled ? 'client.webhooks.disable' : 'client.webhooks.enable')}
      </Button>
      <Button icon={<KeyRound size="1.12em" />} disabled={manager.busy}
        onClick={() => manager.open({ kind: 'rotate', hook })}>{t('client.webhooks.rotate')}</Button>
      <Button danger icon={<Trash2 size="1.12em" />} disabled={manager.busy}
        onClick={() => manager.open({ kind: 'delete', hook })}>{t('client.webhooks.delete')}</Button>
    </div>
    {address && <Example address={address} target={target} connected={!!host?.connected} />}
  </article>;
}

export function Integrations({ hooks, manager }: { hooks: Webhook[]; manager: Manager }) {
  const hook = hooks.find(item => item.id === manager.selected) ?? (manager.mobile ? undefined : hooks[0]);
  if (!hooks.length) return <Center icon={<HookIcon />} title={t('client.webhooks.noHooks')}>
    <p>{t('client.webhooks.introBody')}</p>
    <Button type="primary" icon={<Plus size="1.18em" />} onClick={() => manager.open({ kind: 'create' })}>
      {t('client.webhooks.create')}
    </Button>
  </Center>;
  return <div className={styles.split} data-detail={!!hook && manager.selected === hook.id}>
    <WebhookSidebar mobile={manager.mobile}>
      <div className={styles.rows} aria-label={t('client.webhooks.manage')}>
        {hooks.map(item => <button className={styles.row} key={item.id} aria-current={hook?.id === item.id}
          onClick={() => manager.select(item.id)} type="button">
          <span className={styles.rowTitle}><HookIcon size="1.1em" /><strong>{item.name}</strong></span>
          <span className={styles.meta}>
            <Status enabled={item.enabled} />
            {item.deviceId === null ? t('client.webhooks.byRequest') : manager.host(item.deviceId)?.name}
          </span>
        </button>)}
      </div>
    </WebhookSidebar>
    {hook && <Details key={hook.id} hook={hook} manager={manager} />}
  </div>;
}
