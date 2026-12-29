import { useState, type CSSProperties } from 'react';
import { Button, Input, Modal } from 'antd';
import { KeyRound, ShieldAlert } from 'lucide-react';
import { t } from '../localization/browserClient';
import { AddressField, CopyValue, Problem } from './Common';
import { ForwardDialog } from './ForwardDialog';
import { ProjectPicker } from './ProjectPicker';
import { TargetPicker } from './TargetPicker';
import type { Destination, Webhook } from './protocol';
import type { Manager } from './useWebhooks';
import styles from './webhooks.module.less';

interface Props {
  manager: Manager;
  preferredHost?: string;
  palette: CSSProperties;
}

function initialTarget({ manager, preferredHost, hook }: Props & { hook?: Webhook }): Destination {
  if (hook) return { deviceId: hook.deviceId, cwd: hook.defaultCwd };
  if (manager.snapshot?.deviceRouting) return { deviceId: null };
  // Older servers require a computer on creation and cannot change it later.
  const hosts = manager.snapshot?.computers ?? [];
  const host = hosts.find(item => item.deviceId === preferredHost)
    ?? hosts.find(item => item.projects) ?? hosts.find(item => item.connected) ?? hosts[0];
  return { deviceId: host?.deviceId ?? '' };
}

function SettingsDialog(props: Props & { hook?: Webhook }) {
  const { manager, palette, hook } = props;
  const [name, setName] = useState(hook?.name ?? '');
  const [target, setTarget] = useState(() => initialTarget(props));
  const host = manager.host(target.deviceId);
  const routing = manager.snapshot?.deviceRouting;
  const unbound = routing && target.deviceId === null;
  const validTarget = unbound ? !target.cwd : !!host && (!target.cwd || host.projects);
  const changed = !hook || hook.deviceId !== target.deviceId || (hook.defaultCwd ?? '') !== (target.cwd ?? '');
  const validName = name.trim() && !/[\x00-\x1f\x7f]/.test(name);
  const valid = validTarget && validName && changed;
  const title = routing ? t('client.webhooks.editTarget') : t('client.webhooks.editProject');
  const { busy } = manager;
  const submit = () => {
    if (!valid || busy) return;
    if (hook) void manager.saveTarget(hook, target);
    else void manager.issue({ name, ...target });
  };
  return <Modal open centered width={480} title={hook ? title : t('client.webhooks.create')}
    onCancel={() => manager.open()} onOk={submit} okText={t(hook ? 'client.webhooks.save' : 'client.webhooks.create')}
    okButtonProps={{ disabled: !valid }} confirmLoading={busy} cancelText={t('client.webhooks.cancel')}
    cancelButtonProps={{ disabled: busy }} keyboard={!busy} closable={!busy} maskClosable={false}>
    <div style={palette} className={styles.dialog}>
      {hook ? <strong>{name}</strong> : <label className={styles.field}>{t('client.webhooks.name')}
        <Input autoFocus maxLength={80} value={name} placeholder={t('client.webhooks.nameHint')} disabled={busy}
          onChange={event => setName(event.target.value)} onPressEnter={event => {
            if (!event.nativeEvent.isComposing) submit();
          }} />
      </label>}
      {routing && <TargetPicker computers={manager.snapshot?.computers ?? []} disabled={busy}
        value={target} onSelect={setTarget} />}
      {routing && <p className={styles.hint}>
        {t(unbound ? 'client.webhooks.deviceHint' : 'client.webhooks.fixedHint')}
      </p>}
      <ProjectPicker manager={manager} value={target} editing={!!hook} onSelect={setTarget} />
      {!routing && host && <div className={styles.meta}>{t('client.webhooks.device')}<strong>{host.name}</strong></div>}
      {(!hook || hook.deviceId !== target.deviceId) && <div className={styles.warning}>
        <ShieldAlert size="1.25em" />
        {t(unbound ? 'client.webhooks.unboundPermission' : 'client.webhooks.permission')}
      </div>}
      <Problem issue={unbound || host ? manager.error : 'client.webhooks.choose'} />
    </div>
  </Modal>;
}

export function Dialogs(props: Props) {
  const { manager, palette } = props;
  const { dialog, busy } = manager;
  if (!dialog) return null;
  const close = () => manager.open();
  if (dialog.kind === 'create') return <SettingsDialog {...props} />;
  if (dialog.kind === 'project') return <SettingsDialog {...props} hook={dialog.hook} />;
  if (dialog.kind === 'forward') return <ForwardDialog {...props} entries={dialog.entries} append={dialog.append} />;
  if (dialog.kind === 'issued') return <Modal open centered width={440} keyboard={false}
    title={t(dialog.rotated ? 'client.webhooks.rotated' : 'client.webhooks.created')}
    closable={false} maskClosable={false} footer={<Button type="primary" onClick={close}>
      {t('client.webhooks.saved')}</Button>}>
    <div style={palette} className={styles.dialog}>
      <div className={styles.warning}><KeyRound size="1.2em" />{t('client.webhooks.saveKey')}</div>
      <AddressField address={dialog.credentials.address} />
      <CopyValue label={t('client.webhooks.key')} action={t('client.webhooks.copyKey')} value={dialog.credentials.key} />
    </div>
  </Modal>;
  const confirm = () => {
    if (dialog.kind === 'remove') return manager.edit('remove', dialog.entry.id);
    if (dialog.kind === 'rotate') return manager.issue({ id: dialog.hook.id });
    return manager.edit('delete', dialog.hook.id);
  };
  const title = t(dialog.kind === 'rotate' ? 'client.webhooks.rotate' : 'client.webhooks.delete');
  const prompt = {
    remove: 'client.webhooks.removeConfirm', delete: 'client.webhooks.deleteConfirm',
    rotate: 'client.webhooks.rotateConfirm',
  } as const;
  return <Modal open centered width={400} title={title} okText={title} onOk={confirm}
    onCancel={close} okButtonProps={{ danger: true }} cancelButtonProps={{ disabled: busy, autoFocus: true }}
    cancelText={t('client.webhooks.cancel')} confirmLoading={busy} keyboard={!busy} maskClosable={!busy} closable={false}>
    <div style={palette} className={styles.dialog}>
      <strong>{dialog.kind === 'remove' ? dialog.entry.title || dialog.entry.source : dialog.hook.name}</strong>
      {t(prompt[dialog.kind])}
      <Problem issue={manager.error} />
    </div>
  </Modal>;
}
