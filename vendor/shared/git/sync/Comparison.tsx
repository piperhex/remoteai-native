import { Button } from 'antd';
import { ChevronDown, ChevronRight, FileDiff, GitCompare } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { GitCommitFile, GitDiff } from '../../remote-chat/gitTypes';
import type { SyncRepository } from '../../remote-chat/gitExtras/sync';
import { t } from '../../localization/browserClient';
import { Feedback, Progress, type SyncProps, useQuery } from './common';

interface ContentProps {
  paths: GitCommitFile[];
  read: (path: string) => Promise<GitDiff>;
}

function FilePatch({ path, read }: { path: string; read: ContentProps['read'] }) {
  const { value, error } = useQuery({ path }, () => read(path));
  const patch = useRef<HTMLPreElement>(null);
  useEffect(() => { if (value) patch.current?.scrollIntoView?.({ block: 'nearest' }); }, [value]);
  if (error) return <Feedback error={error} />;
  if (!value) return <Progress />;
  return <>
    {value.truncated && <p>{t('client.git.thisDiffIsLargeOnlyPartOfItIsShown')}</p>}
    <pre ref={patch} className="git-sync-code git-tools-code git-tools-scroll" tabIndex={0}>
      {value.text ? value.text.split('\n').map((line, index) => <span key={index}
        className={line.startsWith('+') ? 'git-sync-add' : line.startsWith('-') ? 'git-sync-remove' : ''}>
        {line || ' '}</span>) : t('client.git.noTextDiffToDisplay')}
    </pre>
  </>;
}

function Files({ paths, read }: ContentProps) {
  const [selected, setSelected] = useState('');
  const [limit, setLimit] = useState(100);
  if (!paths.length) return <p>{t('client.gitSync.noDifferences')}</p>;
  return <div className="git-tools-stack">
    <div className="git-sync-list" role="group" aria-label={t('client.gitSync.files')}>
      {paths.slice(0, limit).map(file => <button type="button" key={file.path} className="git-sync-row"
        aria-expanded={file.path === selected} aria-pressed={file.path === selected}
        onClick={() => setSelected(selected === file.path ? '' : file.path)}>
        {file.path === selected ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <FileDiff size={15} /><span className="git-sync-label">{file.originalPath && file.originalPath + ' → '}
          {file.path}</span><small>{file.status}</small>
      </button>)}
      {paths.length > limit && <Button onClick={() => setLimit(limit + 100)}>{t('client.gitSync.moreFiles')}</Button>}
    </div>
    {selected && <FilePatch key={selected} path={selected} read={read} />}
  </div>;
}

export function CommitFiles({ host, root, id }: { host: SyncProps; root: string; id: string }) {
  const { value, error } = useQuery({ root, id }, () => host.source.commitFiles(root, id));
  if (error) return <Feedback error={error} />;
  if (!value) return <Progress />;
  return <Files key={id} paths={value} read={path => host.source.diff(root, path, id)} />;
}

function CompareFiles({ host, root, from, to }: { host: SyncProps; root: string; from: string; to: string | null }) {
  const read = (path?: string) => host.sync(root, { action: 'compare', from, to, path });
  const { value, error } = useQuery({ root, from, to }, async () => {
    const files = await read();
    if (files.kind !== 'files') throw new Error('client.gitSync.unavailable');
    return files.files;
  });
  if (error) return <Feedback error={error} />;
  if (!value) return <Progress />;
  return <Files key={from + to} paths={value} read={async path => {
    const result = await read(path);
    if (result.kind !== 'diff') throw new Error('client.gitSync.unavailable');
    return result;
  }} />;
}

export function RefPicker({ repo, label, value, choose, allowWorktree, exact }: {
  repo: SyncRepository; label: string; value: string; choose: (value: string) => void;
  allowWorktree?: boolean; exact?: string;
}) {
  return <label className="git-sync-field"><span>{label}</span>
    <select value={value} onChange={event => choose(event.target.value)}>
      {allowWorktree && <option value="">{t('client.gitSync.workingTree')}</option>}
      {exact && <option value={exact}>{t('client.gitSync.fromCommit', { id: exact.slice(0, 12) })}</option>}
      {repo.head && repo.head !== exact && <option value={repo.head}>HEAD · {repo.head.slice(0, 8)}</option>}
      {repo.refs.filter(ref => ref.commit).map(ref => <option key={ref.ref} value={ref.ref}>
        {t(ref.kind === 'tag' ? 'client.gitSync.tags'
          : ref.kind === 'remote' ? 'client.git.remote' : 'client.git.local')}
        {' · '}{ref.name}
      </option>)}
    </select>
  </label>;
}

export function resolveRef(repo: SyncRepository, value: string) {
  return value.startsWith('refs/') ? repo.refs.find(item => item.ref === value)?.commit ?? '' : value;
}

export function Comparison({ host, repo, initial }: { host: SyncProps; repo: SyncRepository; initial: string }) {
  const [from, setFrom] = useState(initial);
  const [to, setTo] = useState<string>(initial === 'refs/heads/' + repo.branch ? '' : repo.head ?? '');
  const base = resolveRef(repo, from);
  const target = resolveRef(repo, to);
  return <div className="git-tools-stack">
    <strong className="git-tools-row"><GitCompare size={16} />{t('client.gitSync.compareAction')}</strong>
    <div className="git-tools-row">
      <RefPicker repo={repo} label={t('client.gitSync.compareFrom')} value={from} choose={setFrom} />
      <RefPicker repo={repo} label={t('client.gitSync.compareTo')} value={to} choose={setTo} allowWorktree />
    </div>
    {base && <CompareFiles key={base + ':' + target} host={host} root={repo.root} from={base} to={target || null} />}
  </div>;
}
