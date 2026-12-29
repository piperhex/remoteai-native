import { useEffect, useRef, useState } from 'react';
import { Button, Input, Spin } from 'antd';
import { Check, FolderOpen, Search } from 'lucide-react';
import { t } from '../localization/browserClient';
import type { Computer, Destination, Project, WebhookApi } from './protocol';
import type { Manager } from './useWebhooks';
import styles from './webhooks.module.less';

interface Props {
  manager: Manager;
  value: Destination;
  onSelect: (target: Destination) => void;
  editing: boolean;
}

interface HostProps {
  client: WebhookApi;
  computer: Computer;
  selected?: string;
  search: string;
  disabled: boolean;
  choose: (path: string) => void;
}

// Keep one slow or disconnected computer from blocking the other project results.
export function useProjects(client: WebhookApi, deviceId: string | undefined, initialSearch = '') {
  const [search, setSearch] = useState(initialSearch);
  const query = search.trim();
  const [projects, setProjects] = useState<Project[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [more, setMore] = useState<string>();
  const [loading, setLoading] = useState(!!deviceId);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!deviceId) return;
    let current = true;
    setLoading(true);
    setFailed(false);
    const timer = window.setTimeout(() => {
      void client.projects(deviceId, query, cursor).then(page => {
        if (!current) return;
        setProjects(previous => {
          if (!cursor) return page.projects;
          const paths = new Set(previous.map(item => item.cwd));
          return [...previous, ...page.projects.filter(item => !paths.has(item.cwd))];
        });
        setMore(page.nextCursor && page.nextCursor !== cursor ? page.nextCursor : undefined);
      }).catch(() => { if (current) setFailed(true); })
        .finally(() => { if (current) setLoading(false); });
    }, query && !cursor ? 300 : 0);
    return () => { current = false; window.clearTimeout(timer); };
  }, [client, deviceId, query, cursor, attempt]);
  const filter = (value: string) => {
    setSearch(value);
    if (value.trim() === query) return;
    setProjects([]);
    setMore(undefined);
    setCursor(undefined);
    setLoading(true);
    setFailed(false);
  };
  return { projects, more, loading, failed, search, filter, load: () => {
    if (failed) setAttempt(previous => previous + 1);
    else setCursor(more);
  } };
}

function HostProjects({ client, computer, selected, search, disabled, choose }: HostProps) {
  const { projects, more, loading, failed, load } = useProjects(client, computer.deviceId, search);
  const manual = /^(?:[a-z]:[\\/]|\/(?!\/))/i.test(search) && !projects.some(item => item.cwd === search);
  const options = manual ? [{ name: t('client.webhooks.useFolder'), cwd: search }, ...projects] : projects;
  return <div role="group" aria-label={computer.name} aria-busy={loading}>
    <div className={styles.projectHost}>{computer.name}{loading && <Spin size="small" />}</div>
    {options.map(({ name, cwd }) => <button type="button" key={cwd}
      className={styles.conversation} disabled={disabled} aria-pressed={selected === cwd} onClick={() => choose(cwd)}>
      <span><strong>{name}</strong><small>{cwd}</small></span>
      {selected === cwd && <Check size="1.15em" />}
    </button>)}
    {failed && <p>{t('client.webhooks.projectFailed')}</p>}
    {!loading && !failed && !options.length && <p>{t('client.webhooks.noProjects')}</p>}
    {!loading && (failed || more) && <Button type="link" disabled={disabled} onClick={load}>
      {t(failed ? 'client.webhooks.refresh' : 'client.webhooks.more')}</Button>}
  </div>;
}

export function ProjectPicker({ manager, value, editing, onSelect }: Props) {
  const toggle = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(editing && value.deviceId !== null);
  const [search, setSearch] = useState('');
  const filterByDevice = manager.snapshot?.deviceRouting ? value.deviceId !== null : editing;
  const hosts = manager.snapshot?.computers.filter(item =>
    item.projects && (!filterByDevice || item.deviceId === value.deviceId)) ?? [];
  const label = t('client.webhooks.searchProject');
  const select = (target: Destination) => {
    onSelect(target);
    setExpanded(false);
    setSearch('');
    toggle.current?.focus();
  };
  return <div className={styles.field}>
    <div className={styles.project}>
      <div>
        <strong>{t('client.webhooks.defaultProject')}</strong>
        {value.cwd ? <code>{value.cwd}</code> : <span className={styles.hint}>{t('client.webhooks.noProject')}</span>}
      </div>
      <Button ref={toggle} icon={<FolderOpen size="1.15em" />} disabled={manager.busy} aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>{t('client.webhooks.chooseProject')}</Button>
    </div>
    {expanded && <>
      <Input prefix={<Search size="1.1em" />} allowClear aria-label={label} placeholder={label}
        maxLength={120} value={search} disabled={manager.busy} onChange={event => setSearch(event.target.value)} />
      <div className={styles.conversations}>
        <button type="button" aria-pressed={!value.cwd} className={styles.conversation}
          disabled={manager.busy} onClick={() => select({ deviceId: value.deviceId })}>
          <span>{t('client.webhooks.noProject')}</span>{!value.cwd && <Check size="1.15em" />}
        </button>
        {hosts.map(computer => <HostProjects key={computer.deviceId + search.trim()} client={manager.client}
          computer={computer} search={search.trim()} disabled={manager.busy}
          selected={value.deviceId === computer.deviceId ? value.cwd : undefined}
          choose={cwd => select({ deviceId: computer.deviceId, cwd })} />)}
        {!hosts.length && <p>{t('client.webhooks.projectsOffline')}</p>}
      </div>
    </>}
    <p className={styles.hint}>
      {t(value.deviceId === null ? 'client.webhooks.projectBinds' : 'client.webhooks.projectHint')}
    </p>
  </div>;
}
