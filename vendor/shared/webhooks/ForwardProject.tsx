import { useId, useState, type CSSProperties } from 'react';
import { Button, Select, Spin, theme } from 'antd';
import { t } from '../localization/browserClient';
import { useProjects } from './ProjectPicker';
import { usePickerWidth } from './TargetPicker';
import type { WebhookApi } from './protocol';
import styles from './webhooks.module.less';
import form from './forward.module.less';

interface Props {
  client: WebhookApi;
  deviceId?: string;
  cwd: string;
  append: boolean;
  disabled: boolean;
  allowEmpty: boolean;
  onChange: (cwd: string) => void;
}

// Project names need not be unique. Keep the path as the value, including when
// the selected project came from a search or a later page.
export function ForwardProject({ client, deviceId, cwd, append, disabled, allowEmpty, onChange }: Props) {
  const id = useId();
  const { token } = theme.useToken();
  const { field, width } = usePickerWidth();
  const { projects, loading, failed, more, load, search, filter } = useProjects(client, deviceId);
  const [chosen, setChosen] = useState<{ value: string; label: string }>();
  const [open, setOpen] = useState(false);
  const label = t('client.webhooks.forwardProject');
  const hint = t('client.webhooks.searchProject');
  const empty = t(append ? 'client.webhooks.allProjects' : 'client.webhooks.withoutProject');
  const options = projects.map(item => ({ value: item.cwd, label: item.name || item.cwd }));
  if (!search.trim() && allowEmpty) options.unshift({ value: '', label: empty });
  const current = options.find(item => item.value === cwd) ?? (chosen?.value === cwd ? chosen : undefined);
  const name = current?.label ?? (cwd.split(/[\\/]/).filter(Boolean).at(-1) || cwd || empty);
  const problem = failed && <div role="alert" className={form.status}>{t('client.webhooks.projectFailed')}</div>;
  const emptyList = loading ? <Spin size="small" /> : problem || t('client.webhooks.noProjects');
  return <div className={styles.field} ref={field}>
    <label htmlFor={id}><strong>{label}</strong></label>
    <Select id={id} aria-label={label} aria-description={hint} placeholder={hint} title={cwd || hint}
      showSearch filterOption={false} searchValue={search} onSearch={value => filter(value.slice(0, 120))}
      onOpenChange={visible => { setOpen(visible); if (!visible) filter(''); }}
      disabled={disabled || !deviceId} value={cwd} labelRender={() => open ? hint : name} options={options}
      onSelect={value => {
        setChosen(options.find(item => item.value === value));
        onChange(value);
      }}
      loading={loading} virtual={false} popupMatchSelectWidth={width} listHeight={214}
      classNames={{ popup: { root: styles.targetPopup } }}
      notFoundContent={emptyList}
      popupRender={menu => <div style={{ '--wh-muted': token.colorTextSecondary } as CSSProperties}>
        {menu}
        {!!options.length && problem}
        {!loading && !failed && !projects.length && !!options.length &&
          <div className={form.status}>{t('client.webhooks.noProjects')}</div>}
        {!loading && (failed || more) && <Button type="link" block onMouseDown={event => event.preventDefault()}
          onClick={load}>{t(failed ? 'client.webhooks.refresh' : 'client.webhooks.more')}</Button>}
      </div>}
      optionRender={({ data }) => <div className={form.option}>
        <span>{data.label}</span>
        {data.value && <small>{data.value}</small>}
      </div>} />
  </div>;
}
