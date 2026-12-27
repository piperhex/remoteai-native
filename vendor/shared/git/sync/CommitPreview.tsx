import { Button } from 'antd';
import { ChevronDown, ChevronRight, GitCommitHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { displayError, t } from '../../localization/browserClient';
import { snapshotOf, type SyncCommit, type SyncResponse } from '../../remote-chat/gitExtras/sync';
import { CommitFiles } from './Comparison';
import { loadPreview } from './previewQueue';
import { Feedback, Progress, type SyncProps } from './common';
import { destination, isPull, type Ready, type TransferMode } from './transfer';

type Preview = Extract<SyncResponse, { kind: 'preview' }>;

interface PreviewProps {
  host: SyncProps;
  row: Ready;
  mode: TransferMode;
  onReady: () => void;
  id: string;
}

export function CommitPreview({ host, row, mode, onReady, id }: PreviewProps) {
  const incoming = isPull(mode);
  const [result, setResult] = useState<Preview>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [selected, choose] = useState('');
  const active = useRef(true);
  const initial = useRef(onReady);
  const page = async (previous?: Preview) => {
    setLoading(true); setError('');
    try {
      const response = await loadPreview(host.sync, row.entry.root, { action: 'preview',
        snapshot: snapshotOf(row.repo), destination: destination(row), incoming, skip: previous?.commits.length ?? 0,
      }, () => active.current);
      if (!response || !active.current) return;
      if (response.kind !== 'preview') throw new Error('client.gitSync.unavailable');
      setResult(previous ? { ...response, commits: previous.commits.concat(response.commits) } : response);
      initial.current();
    } catch (error) { if (active.current) setError(displayError(error)); }
    finally { if (active.current) setLoading(false); }
  };
  // Parent remounts this preview on every endpoint change. Rapid typing never queues a series of Git processes.
  useEffect(() => {
    active.current = true;
    const timer = setTimeout(() => { void page(); }, 180);
    return () => { active.current = false; clearTimeout(timer); };
  }, [id]);
  if (!result && !error) return <Progress />;
  return <div className="git-tools-stack">
    {result && <>
      <div className="git-tools-row">
        <GitCommitHorizontal size={16} />
        <strong>{t(incoming ? 'client.gitSync.incoming' : 'client.gitSync.outgoing', { count: result.total })}</strong>
        {result.diverged && <small>{t('client.gitSync.diverged')}</small>}
      </div>
      {result.commits.length > 0 && <div className="git-sync-list">
        {result.commits.map(commit => <CommitRow key={commit.hash} commit={commit} selected={selected}
          onSelect={hash => choose(selected === hash ? '' : hash)} />)}
        {result.hasMore && <Button loading={loading} onClick={() => void page(result)}>
          {t('client.gitSync.moreCommits')}</Button>}
      </div>}
      {selected && <CommitFiles key={selected} host={host} root={row.entry.root} id={selected} />}
    </>}
    {error && <>
      <Feedback error={error} />
      <div><Button disabled={loading} onClick={() => void page(result)}>{t('client.terminal.retry')}</Button></div>
    </>}
  </div>;
}

function CommitRow({ commit, selected, onSelect }: {
  commit: SyncCommit; selected: string; onSelect: (hash: string) => void;
}) {
  const expanded = selected === commit.hash;
  return <button type="button" className="git-sync-row" aria-pressed={expanded} aria-expanded={expanded}
    onClick={() => onSelect(commit.hash)}>
    {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
    <code>{commit.hash.slice(0, 8)}</code>
    <span className="git-sync-label">{commit.subject}</span><small>{commit.author}</small>
  </button>;
}
