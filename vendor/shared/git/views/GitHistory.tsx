import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { InputRef } from 'antd';
import { gitGraph, GRAPH_ROW_HEIGHT } from '../../remote-chat/gitGraph';
import { GIT_HISTORY_CONTENT_WIDTH, GIT_HISTORY_DATE_FORMAT } from '../../remote-chat/gitHistoryLayout';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { t, getLocale } from '../../localization/browserClient';
import { useGitHistoryScroll } from './useGitHistoryScroll';
import { GitCommitMenu } from './GitCommitMenu';
import { GitIcon } from './GitIcon';
import type { GitCommit } from '../../remote-chat/gitTypes';
import { GitHistoryRepository } from './GitHistoryRepository';
import { HistorySearch } from '../timeline/HistorySearch';
import { HistoryDialog } from '../timeline/HistoryDialog';
import { historyTarget, type HistoryTarget } from '../timeline/historyActions';
import './gitHistory.css';

const HISTORY_STYLE = { '--git-history-compact-width': `${GIT_HISTORY_CONTENT_WIDTH}px`,
  '--git-history-compact-height': `${GRAPH_ROW_HEIGHT}px` } as CSSProperties;

export function GitHistory({ panel, connected, onPatch }: {
  panel: RemoteGit; connected: boolean; onPatch?: (commit: GitCommit) => Promise<void>;
}) {
  const [target, setTarget] = useState<HistoryTarget>();
  const input = useRef<InputRef>(null);
  const [backup, setBackup] = useState<{ root: string; hash: string }>();
  useEffect(() => { setTarget(undefined); setBackup(undefined); }, [panel.historyRepository, panel.client]);
  const search = panel.timeline;
  const result = search.available ? search.result : undefined;
  const visible = result ? { ...panel, commits: result.commits, hasMore: result.hasMore,
    busy: panel.busy || result.loading, historyRepository: JSON.stringify([panel.historyRepository, search.generation]),
    more: search.more } : panel;
  const graph = useMemo(() => gitGraph(visible.commits), [visible.commits]);
  const pagination = useGitHistoryScroll(visible, connected);
  return <><GitHistoryRepository panel={panel} connected={connected} />
    {search.available && <HistorySearch inputRef={input} search={search} disabled={panel.busy || !connected} />}
    {backup && backup.root === panel.historyRepository && <button type="button" className="gt-backup"
      onClick={() => { void search.jump(backup.hash); setBackup(undefined); }}>
      {t('client.gitTimeline.backup', { hash: backup.hash.slice(0, 10) })}</button>}
    {target && target.root === panel.historyRepository && <HistoryDialog target={target} panel={panel}
      close={() => setTarget(undefined)} completed={hash => {
        if (hash) setBackup({ root: target.root, hash });
        setTarget(undefined);
      }} />}
    <div className="git-history" style={HISTORY_STYLE} ref={pagination.list} onScroll={pagination.onScroll}>
    {panel.changes && !visible.busy && !visible.commits.length && !result?.error &&
      <p className="git-notice">{t(result ? 'client.gitTimeline.noMatches' : 'client.git.noCommitsYet')}</p>}
    {graph.rows.map(row => <GitCommitMenu key={`${row.commit.repository ?? ''}:${row.commit.hash}`} commit={row.commit} panel={panel}
      connected={connected} onPatch={onPatch}
      onAction={command => setTarget(historyTarget(panel, row.commit, command))}>
      <button type="button" className="git-history-row" aria-pressed={panel.detail?.commit?.hash === row.commit.hash}
        title={row.commit.subject} data-head={row.commit.refs.some(ref => ref.startsWith('HEAD'))}
      onKeyDown={event => {
        if (!search.available || event.nativeEvent.isComposing || !connected || panel.busy) return;
        if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
          event.preventDefault(); input.current?.focus({ cursor: 'all' });
        } else if (event.key === 'F2' && row.commit.parents.length < 2) {
          const prompt = historyTarget(panel, row.commit, 'reword');
          if (prompt.branch) { event.preventDefault(); setTarget(prompt); }
        } else if (event.altKey && event.key === 'Enter') {
          event.preventDefault(); setTarget(historyTarget(panel, row.commit, 'details'));
        }
      }}
      style={{ minWidth: `calc(${row.width}px + var(--git-history-content-width, 0px))` }}
      disabled={!connected || panel.busy} onClick={() => panel.setDetail({ kind: 'files', commit: row.commit })}>
      <svg className="git-history-graph" width={row.width} aria-hidden="true">
        {row.lines.map((line, index) => <line key={index} x1={line.x1} x2={line.x2}
          y1={`${line.y1 / GRAPH_ROW_HEIGHT * 100}%`} y2={`${line.y2 / GRAPH_ROW_HEIGHT * 100}%`}
          stroke={line.color} strokeWidth="1.5" />)}
        <circle cx={row.x} cy="50%" r="4" fill={row.color}
          stroke="var(--git-surface, white)" strokeWidth="1.5" />
      </svg>
      <span className="git-history-text">
        <span className="git-history-summary"><strong>{row.commit.subject}</strong>
          <span className="git-refs">
            {row.commit.repositoryPath && <em title={row.commit.repositoryPath}>{row.commit.repositoryPath}</em>}
            {row.commit.refs.map(ref => <em key={ref} title={ref}><GitIcon name="tag" /><span>{ref}</span></em>)}
          </span>
        </span>
        <small className="git-history-hash">{row.commit.hash.slice(0, 8)}</small>
        <small className="git-history-author">{row.commit.author}</small>
        <time dateTime={row.commit.date}>{
          new Date(row.commit.date).toLocaleString(getLocale(), GIT_HISTORY_DATE_FORMAT)}</time>
      </span>
    </button></GitCommitMenu>)}
    <div ref={pagination.end} className="git-history-end">
      {visible.hasMore && pagination.loadingMore && <span role="status">{t("client.projectBrowser.loading")}</span>}
      {visible.hasMore && pagination.failed && <button type="button" className="git-more"
        disabled={panel.busy || !connected} onClick={pagination.retry}>{t("client.terminal.retry")}</button>}
    </div>
  </div></>;
}
