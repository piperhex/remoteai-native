import { Button, Input, Popconfirm } from 'antd';
import { useGitProject } from '../../remote-chat/gitExtras/useGitProject';
import { GitFeedback, useProjectTheme } from '../project/GitLogin';
import { CloneOptions, UrlFields } from '../project/GitUrlFields';
import styles from '../project/GitProject.module.less';
import { GitIcon } from '../views/GitIcon';
import { RepositoryLogin } from '../project/RepositoryLogin';
import { useState } from 'react';
import { displayError, t } from '../../localization/browserClient';
import { snapshotOf, validRemoteUrl, type SyncRemote, type SyncRepository } from '../../remote-chat/gitExtras/sync';
import { Feedback, SyncFrame, type SyncProps, type Writer, useSyncWrite } from './common';

export function Setup(props: SyncProps) {
  const { panel, sync } = props;
  const writer = useSyncWrite(props);
  const style = useProjectTheme();
  const model = useGitProject({ cwd: panel.cwd, sync, choose: () => {
    panel.closeSync();
    void panel.refresh();
    props.onRefresh?.();
  } });
  const { clone, form, job, change, created } = model;
  const { url, recursive, shallow, depth, branch } = form;
  const submit = () => {
    if (clone && (form.method !== 'system' || model.verified)) { model.submit(); return; }
    // Keep the original unauthenticated path available for older project computers.
    writer.run(panel.cwd, clone
      ? { action: 'clone', url: url.trim(), recursive, ...(shallow && { depth: Number(depth) }) }
      : { action: 'init', branch: branch.trim() }, panel.closeSync);
  };
  const disabled = !model.ready || writer.disabled;
  const select = (mode: 'init' | 'clone') => { change({ mode }); writer.clear(); };
  const footer = job.busy
    ? <Button disabled={job.running?.cancelling} onClick={job.cancel}>{t('client.accounts.cancel')}</Button>
    : <Button type="primary" loading={panel.busy} disabled={disabled} onClick={submit}>
      {t(clone ? 'client.gitSync.clone' : 'client.gitSync.init')}
    </Button>;
  return <SyncFrame host={props} title={t('client.gitSync.setup')} footer={created
    ? <Button type="primary" onClick={model.open}>{t('client.gitProject.open')}</Button> : footer}>
    <section style={style} className={styles.manage}>
      <fieldset disabled={job.busy || !!job.trust || !!created}>
        <div className="git-tools-row git-sync-tabs">
          <Button aria-pressed={!clone} icon={<GitIcon name="newFolder" />} type={!clone ? 'primary' : 'default'}
            onClick={() => select('init')}>{t('client.gitSync.init')}</Button>
          <Button aria-pressed={clone} icon={<GitIcon name="fork" />} type={clone ? 'primary' : 'default'}
            onClick={() => select('clone')}>{t('client.gitSync.clone')}</Button>
        </div>
        <p className="git-sync-path">{panel.cwd}</p>
        <p className="git-tools-message">{t('client.gitSync.setupHint')}</p>
        {clone ? <><UrlFields model={model} /><CloneOptions model={model} /></> :
          <label className="git-sync-field"><span>{t('client.gitSync.initialBranch')}</span>
            <Input maxLength={200} value={branch} onChange={e => change({ branch: e.target.value })} /></label>}
      </fieldset>
      <GitFeedback job={job} url={url} verified={clone && model.verified} />
      {created?.partial && <div role="alert">{t('client.gitProject.partial')}</div>}
      {created?.saveFailed && <div role="alert">{t('client.gitProject.saveFailed')}</div>}
      <Feedback error={writer.error} />
    </section>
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
  const [login, setLogin] = useState<SyncRemote>();
  const remove = (remote: SyncRemote) => writer.run(repo.root, {
    action: 'removeRemote', remote: remote.name, version: remote.version, snapshot: snapshotOf(repo),
  }, refresh);
  if (login) return <RepositoryLogin root={repo.root} remote={login} sync={props.host.sync}
    close={() => setLogin(undefined)} />;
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
        {!item.multiple && !item.redacted && validRemoteUrl(item.url) &&
          <Button disabled={writer.disabled} onClick={() => setLogin(item)}>
            {t('client.gitProject.manage')}</Button>}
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
