import { Button, Checkbox, Input } from 'antd';
import { GitIcon } from '../views/GitIcon';
import { useId } from 'react';
import { t } from '../../localization/browserClient';
import { snapshotOf } from '../../remote-chat/gitExtras/sync';
import { CommitPreview } from './CommitPreview';
import { Feedback, Progress, repoName, type SyncProps, useSyncWrite } from './common';
import { Remotes } from './Settings';
import { usePreviewFetch } from './usePreviewFetch';
import { autoFetch, destination, isPull, isPush, previewKey, ready, validTarget,
  type Ready, type Target, type TransferMode } from './transfer';

interface Props {
  host: SyncProps;
  row: Target;
  mode: TransferMode;
  update: (changes: Partial<Target>) => void;
  refresh: () => void;
  finished: boolean;
}

export function TransferRow(props: Props) {
  const { host, row, mode, update, finished } = props;
  const { panel, connected } = host;
  const label = repoName(row.entry);
  const chosen = row.selected && mode === 'push' && ready(row) ? destination(row).source : undefined;
  const head = chosen?.id ?? row.repo?.head;
  const disabled = panel.busy || !connected || finished;
  return <section className="git-sync-box git-tools-stack" data-selected={row.selected}
    data-complete={row.state === 'done'} aria-label={label}>
    <div className="git-tools-row">
      <Checkbox disabled={!ready(row) || disabled || mode === 'commitPush'}
        aria-label={t('client.gitSync.pickRepo', { repository: label })} checked={row.selected}
        onChange={e => update({ selected: e.target.checked, previewKey: '', editing: false })}>
        <strong>{label}</strong>
      </Checkbox>
      {ready(row) && <span className="git-sync-path">{chosen?.branch ?? row.repo.branch ?? t('client.git.detachedHead')}
        {head && ' · ' + head.slice(0, 8)}</span>}
      {!ready(row) && <small>{t('client.gitSync.unavailableRepo')}</small>}
      {row.state === 'working' && <Progress />}
      {row.state === 'done' && <span className="git-sync-status">
        <GitIcon name="complete" size={15} />{t('client.gitSync.completed')}</span>}
      {row.state === 'failed' && <span className="git-tools-danger">{t('client.gitSync.failed')}</span>}
      {row.state === 'skipped' && <small>{t('client.gitSync.skipped')}</small>}
    </div>
    {row.selected && ready(row) && <TransferSettings {...props} row={row} />}
    {row.error && <Feedback error={row.error} />}
    {row.state === 'failed' && ready(row) && <Recovery host={host} row={row} mode={mode} />}
  </section>;
}

function Recovery({ host, row, mode }: { host: SyncProps; row: Ready; mode: TransferMode }) {
  const location = { root: row.entry.root, destination: destination(row), setUpstream: row.setUpstream };
  const push = isPush(mode);
  if (row.source !== row.repo.branch) return <p className="git-tools-message">{t('client.gitSync.changeTarget')}</p>;
  return <div className="git-tools-row">
    {push && <Button disabled={host.panel.busy} onClick={() => host.panel.requestSync('pull', location)}>
      {t('client.gitSync.pullChanges')}</Button>}
    <Button disabled={host.panel.busy} onClick={() => host.panel.requestSync(mode, location)}>
      {t('client.gitSync.reviewAgain')}</Button>
  </div>;
}

type LiveProps = Props & { row: Ready };
function TransferSettings(props: LiveProps) {
  const { host, row, mode, update, refresh, finished } = props;
  const edit = (editing: boolean) => update({ editing, previewKey: '' });
  const writer = useSyncWrite(host);
  const { repo } = row;
  const { remote, pending, error, refresh: refetch } = usePreviewFetch(props);
  const pushing = isPush(mode);
  const address = row.allRemotes ? repo.remotes.map(item => item.name).join(' · ')
    : pushing ? remote?.pushUrl : remote?.url;
  const key = previewKey(row, mode);
  const dest = destination(row);
  const disabled = writer.disabled || finished;
  const fetch = autoFetch(mode) ? refetch : () => writer.run(repo.root, {
    action: 'fetch', remote: dest.remote, version: dest.version, snapshot: snapshotOf(repo),
  }, refresh);
  if (finished) return <span className="git-sync-path">{row.source} {pushing ? '→' : '←'} {row.allRemotes
    ? repo.remotes.map(item => item.name).join(' · ') : row.remote}
    {mode !== 'fetch' && '/' + row.target}</span>;
  if (!remote && repo.remotes.length > 0 && !row.editing) return <>
    <Feedback error="client.gitSync.chooseTarget" />
    <DestinationPicker {...props} />
  </>;
  if (!remote || row.editing) return <>
    <div className="git-tools-row">
      {!remote && <span>{t('client.gitSync.noRemotes')}</span>}
      {remote && <Button disabled={writer.disabled} onClick={() => edit(false)}>
        {t('client.gitSync.back')}</Button>}
    </div>
    <Remotes host={host} repo={repo} writer={writer} refresh={refresh} />
    <Feedback error={writer.error} />
  </>;
  return <>
    {mode === 'fetch' && repo.remotes.length > 1 && <Checkbox checked={row.allRemotes}
      onChange={event => update({ allRemotes: event.target.checked, full: false })}>
      {t('client.gitSync.allRemotes')}</Checkbox>}
    {!row.allRemotes && <DestinationPicker {...props} />}
    <div className="git-tools-row">
      <span className="git-sync-path">{address || t('client.gitSync.addressHidden')}</span>
      <Button type="link" size="small" disabled={disabled} onClick={() => edit(true)}>
        {t('client.gitSync.remotes')}</Button>
      {mode !== 'fetch' && <Button type="link" size="small" loading={pending} aria-busy={pending}
        aria-label={t('client.gitSync.fetchLatest')}
        disabled={disabled || remote.multiple || pending}
        icon={<GitIcon name="refresh" size={13} />} onClick={fetch}>{t('client.gitSync.fetchLatest')}</Button>}
    </div>
    {(remote.multiple || (row.allRemotes && repo.remotes.some(item => item.multiple)))
      && <Feedback error="client.gitSync.multipleUrls" />}
    {pushing && remote.differentPush && <p className="git-tools-message">{t('client.gitSync.pushTargetChanged')}</p>}
    {mode === 'fetch' && repo.shallow && <Checkbox checked={row.full}
      onChange={e => update({ full: e.target.checked, allRemotes: false })}>{t('client.gitSync.unshallow')}</Checkbox>}
    {mode !== 'fetch' && !row.source && <Feedback error="client.gitSync.needBranch" />}
    {row.source && row.source !== repo.branch && !dest.source && <Feedback error="client.gitSync.invalidSource" />}
    {mode === 'push' && !row.repo.head && !dest.source && <Feedback error="client.gitSync.noCommits" />}
    {pushing && <>
      {!pending && !error && !dest.expected && <small>{t('client.gitSync.publishHint')}</small>}
      <Checkbox checked={row.setUpstream} disabled={disabled}
        onChange={e => update({ setUpstream: e.target.checked })}>{t('client.gitSync.setUpstream')}</Checkbox>
    </>}
    {isPull(mode) && !pending && !error && !dest.expected && <small>{t('client.gitSync.noRefs')}</small>}
    {pushing && !row.target.trim() && <small>{t('client.gitSync.chooseTarget')}</small>}
    {isPull(mode) && repo.dirty && <p className="git-tools-message">{t('client.gitUpdate.autoSave')}</p>}
    <Feedback error={error || writer.error} />
    {row.plan && <div>
      <strong>{t('client.gitSync.newCommit')}</strong>
      <ul className="git-sync-add-files">
        {[...new Set([...row.plan.files.map(file => file.path), ...row.plan.references.keys()])]
          .map(path => <li key={path}>{path}</li>)}
      </ul>
    </div>}
    {mode !== 'fetch' && validTarget(row, mode) && <CommitPreview key={key} id={key} row={row} mode={mode}
      host={host} onReady={() => update({ previewKey: key })} />}
  </>;
}

function DestinationPicker({ row, mode, update }: LiveProps) {
  const { repo } = row;
  const id = useId();
  const remotePrefix = 'refs/remotes/' + row.remote + '/';
  const names = repo.refs.filter(ref => ref.kind === 'remote' && ref.ref.startsWith(remotePrefix))
    .map(ref => ref.ref.slice(remotePrefix.length));
  const pickSource = (source: string) => {
    const tracking = source === repo.branch ? repo.upstream : null;
    update({ source, target: tracking?.target ?? source, setUpstream: !tracking,
      remote: tracking?.remote ?? row.remote, previewKey: '' });
  };
  return <div className="git-tools-row git-sync-targets">
    {mode === 'push' && <label className="git-sync-field"><span>{t('client.gitSync.sourceBranch')}</span>
      <select value={row.source} onChange={e => pickSource(e.target.value)}>
        {!row.source && <option value="">{t('client.git.detachedHead')}</option>}
        {row.source && !repo.refs.some(item => item.kind === 'branch' && item.name === row.source)
          && <option disabled value={row.source}>{row.source}</option>}
        {repo.refs.filter(ref => ref.kind === 'branch').map(ref => <option key={ref.ref}>{ref.name}</option>)}
      </select>
    </label>}
    {mode === 'push' && <GitIcon name="forward" className="git-sync-arrow" size={15} />}
    <label className="git-sync-field"><span>{t('client.gitSync.remotes')}</span>
      <select value={row.remote} onChange={e => update({ remote: e.target.value, previewKey: '' })}>
        {!repo.remotes.some(item => item.name === row.remote) && <option value={row.remote} disabled>—</option>}
        {repo.remotes.map(remote => <option key={remote.name}>{remote.name}</option>)}
      </select>
    </label>
    {mode !== 'fetch' && <label className="git-sync-field"><span>{t('client.gitSync.targetBranch')}</span>
      {isPush(mode) ? <>
        <Input autoComplete="off" spellCheck={false} value={row.target} list={id} maxLength={200}
          onChange={e => update({ target: e.target.value, previewKey: '' })} />
        <datalist id={id}>{names.map(name => <option key={name} value={name} />)}</datalist>
      </> : <select value={row.target} onChange={e => update({ target: e.target.value, previewKey: '' })}>
        {!names.includes(row.target) && <option value={row.target}>{row.target || '—'}</option>}
        {names.map(name => <option key={name}>{name}</option>)}
      </select>}
    </label>}
  </div>;
}
