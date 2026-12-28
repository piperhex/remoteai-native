import { Button, Checkbox, Input, InputNumber, Popconfirm } from 'antd';
import { GitIcon } from '../views/GitIcon';
import { useState } from 'react';
import { displayError, t } from '../../localization/browserClient';
import { snapshotOf, validRemoteUrl, type SyncRemote, type SyncRepository } from '../../remote-chat/gitExtras/sync';
import { Feedback, SyncFrame, type SyncProps, type Writer, useSyncWrite } from './common';

export function Setup(props: SyncProps) {
  const [clone, setClone] = useState(false);
  const [branch, setBranch] = useState('main');
  const [url, setUrl] = useState('');
  const [shallow, setShallow] = useState(false);
  const [depth, setDepth] = useState<number | null>(50);
  const [recursive, setRecursive] = useState(false);
  const writer = useSyncWrite(props);
  const { panel } = props;
  const valid = clone ? validRemoteUrl(url) && (!shallow || depth) : branch.trim();
  const submit = () => writer.run(panel.cwd, clone
    ? { action: 'clone', url: url.trim(), recursive, ...(depth && shallow && { depth }) }
    : { action: 'init', branch: branch.trim() }, panel.closeSync);
  return <SyncFrame host={props} title={t('client.gitSync.setup')} footer={
    <Button type="primary" loading={panel.busy} disabled={!valid || writer.disabled} onClick={submit}>
      {t(clone ? 'client.gitSync.clone' : 'client.gitSync.init')}
    </Button>}>
    <div className="git-tools-row git-sync-tabs">
      <Button aria-pressed={!clone} icon={<GitIcon name="newFolder" />} type={!clone ? 'primary' : 'default'}
        onClick={() => { setClone(false); writer.clear(); }}>{t('client.gitSync.init')}</Button>
      <Button aria-pressed={clone} icon={<GitIcon name="fork" />} type={clone ? 'primary' : 'default'}
        onClick={() => { setClone(true); writer.clear(); }}>{t('client.gitSync.clone')}</Button>
    </div>
    <p className="git-sync-path">{panel.cwd}</p>
    <p className="git-tools-message">{t('client.gitSync.setupHint')}</p>
    {clone ? <>
      <Address value={url} setValue={setUrl} />
      <div className="git-tools-row">
        <Checkbox checked={shallow} onChange={e => setShallow(e.target.checked)}>
          {t('client.gitSync.shallow')}</Checkbox>
        {shallow && <label>{t('client.gitSync.depth')} <InputNumber value={depth} onChange={setDepth}
          min={1} max={1_000_000} precision={0} /></label>}
      </div>
      <Checkbox checked={recursive} onChange={e => setRecursive(e.target.checked)}>
        {t('client.gitSync.recursive')}</Checkbox>
    </> : <label className="git-sync-field"><span>{t('client.gitSync.initialBranch')}</span>
      <Input maxLength={200} value={branch} onChange={e => setBranch(e.target.value)} /></label>}
    <Feedback error={writer.error} />
  </SyncFrame>;
}

function Address({ value, setValue }: { value: string; setValue: (url: string) => void }) {
  const invalid = !!value.trim() && !validRemoteUrl(value);
  return <label className="git-sync-field"><span>{t('client.gitSync.remoteUrl')}</span>
    <Input type="text" autoComplete="off" spellCheck={false} maxLength={2048}
      aria-label={t('client.gitSync.remoteUrl')} aria-invalid={invalid}
      value={value} onChange={event => setValue(event.target.value)} placeholder="https://…" />
    {invalid && <small className="git-tools-message">{t('client.gitSync.invalidUrl')}</small>}
  </label>;
}

export interface SettingsProps {
  host: SyncProps;
  repo: SyncRepository;
  writer: Writer;
  refresh: () => void;
}

function RemoteEditor({ props, remote, cancel }: {
  props: SettingsProps; remote?: SyncRemote; cancel: () => void;
}) {
  const { repo, writer, refresh } = props;
  const [name, setName] = useState(remote?.name ?? (repo.remotes.length ? '' : 'origin'));
  const [url, setUrl] = useState(remote?.redacted ? '' : remote?.url ?? '');
  const values = { snapshot: snapshotOf(repo), url: url.trim() };
  const save = () => writer.run(repo.root, remote
    ? { ...values, action: 'editRemote', remote: remote.name, version: remote.version }
    : { ...values, action: 'addRemote', name: name.trim() }, () => { refresh(); cancel(); });
  return <div className="git-tools-stack git-sync-box">
    <label className="git-sync-field"><span>{t('client.gitSync.remoteName')}</span>
      <Input value={name} disabled={!!remote} maxLength={200} onChange={event => setName(event.target.value)} />
    </label>
    <Address value={url} setValue={setUrl} />
    {remote?.redacted && <p className="git-tools-message">{t('client.gitSync.remoteRedacted')}</p>}
    {remote && remote.differentPush && <p className="git-sync-path">
      {t('client.gitSync.pushUrl')} · {remote.pushUrl || t('client.gitSync.addressHidden')}</p>}
    <div className="git-tools-row">
      <Button type="primary" disabled={writer.disabled || !name.trim() || !validRemoteUrl(url)
        || remote?.url === url.trim()} onClick={save}>
        {t('client.gitSync.save')}</Button>
      <Button disabled={writer.disabled} onClick={cancel}>{t('client.accounts.cancel')}</Button>
    </div>
  </div>;
}

export function Remotes(props: SettingsProps) {
  const { repo, writer, refresh } = props;
  const [editing, setEditing] = useState<SyncRemote | 'add' | null>(repo.remotes.length ? null : 'add');
  const remove = (remote: SyncRemote) => writer.run(repo.root, {
    action: 'removeRemote', remote: remote.name, version: remote.version, snapshot: snapshotOf(repo),
  }, refresh);
  if (editing) return <RemoteEditor props={props} remote={editing === 'add' ? undefined : editing}
    cancel={() => { setEditing(null); writer.clear(); }} />;
  return <div className="git-tools-stack">
    <div className="git-tools-row">
      <Button type="primary" onClick={() => setEditing('add')}>{t('client.gitSync.addRemote')}</Button>
    </div>
    {repo.remotes.map(item => <section key={item.name} className="git-sync-box git-tools-stack">
      <strong>{item.name}</strong>
      <span className="git-sync-path">{item.url || t('client.gitSync.addressHidden')}</span>
      {item.differentPush && <p className="git-sync-path">
        {t('client.gitSync.pushUrl')} · {item.pushUrl || t('client.gitSync.addressHidden')}</p>}
      {item.multiple && <p className="git-tools-message">{t('client.gitSync.multipleUrls')}</p>}
      <div className="git-tools-row">
        <Button disabled={writer.disabled || item.multiple} onClick={() => setEditing(item)}>
          {t('client.gitSync.editRemote')}</Button>
        <Popconfirm title={t('client.gitSync.removeWarning')} overlayStyle={{ maxWidth: 400 }}
          okButtonProps={{ danger: true }} onConfirm={() => remove(item)}
          okText={t('client.gitSync.removeRemote')} cancelText={t('client.accounts.cancel')}>
          <Button disabled={writer.disabled || item.multiple} danger>{t('client.gitSync.removeRemote')}</Button>
        </Popconfirm>
      </div>
    </section>)}
  </div>;
}

export function Mappings({ host, repo, writer, refresh }: SettingsProps) {
  const [path, setPath] = useState('');
  const [matches, setMatches] = useState<string[]>();
  const [limited, setLimited] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const scan = async () => {
    if (loading) return;
    setLoading(true); setError('');
    try {
      const result = await host.sync(repo.root, { action: 'scan' });
      if (result.kind !== 'candidates') throw new Error('client.gitSync.unavailable');
      setMatches(result.paths); setLimited(result.limited);
    } catch (error) { setError(displayError(error)); }
    finally { setLoading(false); }
  };
  const attach = (name: string, include: boolean) => writer.run(repo.root, {
    action: 'mapRepository', path: name, include, snapshot: snapshotOf(repo),
  }, refresh);
  return <div className="git-tools-stack">
    <p className="git-tools-message">{t('client.gitSync.mappingsHint')}</p>
    {repo.mappings.map(name => <div key={name} className="git-tools-row git-sync-box">
      <GitIcon name="repository" /><span className="git-sync-path">{name}</span>
      <Button disabled={writer.disabled} onClick={() => attach(name, false)}>{t('client.gitSync.detach')}</Button>
    </div>)}
    <div className="git-tools-row">
      <Input className="git-sync-grow" value={path} placeholder={t('client.gitSync.projectPath')}
        aria-label={t('client.gitSync.projectPath')} onChange={event => setPath(event.target.value)} />
      <Button type="primary" disabled={!path.trim() || writer.disabled || loading}
        onClick={() => attach(path.trim(), true)}>{t('client.gitSync.attach')}</Button>
      <Button icon={<GitIcon name="search" size={14} />} loading={loading} onClick={() => void scan()}>
        {t('client.gitSync.scan')}</Button>
    </div>
    <small>{t('client.gitSync.scanHint')}</small>
    {limited && <small>{t('client.gitSync.scanLimit')}</small>}
    <Feedback error={error} />
    {matches && (matches.length ? <div className="git-sync-list">
      {matches.map(name => <button type="button" className="git-sync-row" key={name}
        onClick={() => setPath(name)}><GitIcon name="fork" />{name}</button>)}
    </div> : <p>{t('client.gitSync.noCandidates')}</p>)}
  </div>;
}
