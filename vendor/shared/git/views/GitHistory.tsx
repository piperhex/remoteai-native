import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { InputRef } from 'antd';
import { gitGraph, GRAPH_ROW_HEIGHT } from '../../remote-chat/gitGraph';
import { GIT_HISTORY_CONTENT_WIDTH, GIT_HISTORY_DATE_FORMAT } from '../../remote-chat/gitHistoryLayout';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import type { GitCommit } from '../../remote-chat/gitTypes';
import { displayError, getLocale, t } from '../../localization/browserClient';
import { useGitHistoryScroll } from './useGitHistoryScroll';
import { GitHistoryRepository } from './GitHistoryRepository';
import { HistorySearch } from '../timeline/HistorySearch';
import { HistoryDialog } from '../timeline/HistoryDialog';
import { HistoryViewMenu } from '../timeline/HistoryViewMenu';
import { HistoryRow } from '../timeline/HistoryRow';
import { useLogOptions, useUnpickedCommits } from '../timeline/useLogOptions';
import { useHistoryNavigation } from '../timeline/useHistoryNavigation';
import { historyTarget, type HistoryCommand, type HistoryTarget } from '../timeline/historyActions';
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
  const { options, toggle } = useLogOptions();
  const comparison = useUnpickedCommits(panel, connected && options.notPicked);
  const { commits, hasMore } = visible;
  const graph = useMemo(() => gitGraph(commits, { longEdges: options.longEdges, pendingParents: hasMore && !result }),
    [commits, options.longEdges, hasMore, result]);
  const pagination = useGitHistoryScroll(visible, connected);
  const locale = getLocale();
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, {
    ...GIT_HISTORY_DATE_FORMAT, hourCycle: 'h23',
  }), [locale]);
  const filteredBranch = result?.request.action === 'search' && !!result.request.filters.branch?.trim();
  const metadata = !!(commits[0] ?? panel.commits[0])?.commitDate;
  const menu = <HistoryViewMenu options={options} toggle={toggle} active={connected}
    filteredBranch={filteredBranch} metadata={metadata} />;
  const navigation = useHistoryNavigation(visible, pagination, connected);
  const { jump } = navigation;
  const onAction = (commit: GitCommit, command: HistoryCommand) => {
    if (command === 'details') {
      navigation.clear();
      panel.setDetail({ kind: 'files', commit });
      return;
    }
    setTarget(historyTarget(panel, commit, command));
  };
  const keyDown = (event: KeyboardEvent<HTMLButtonElement>, commit: GitCommit) => {
    if (event.nativeEvent.isComposing || !connected || panel.busy) return;
    if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      if (event.key === 'ArrowLeft' && commit.parents[0] && (!result || navigation.find(commit.parents[0]))) {
        event.preventDefault();
        jump(commit.parents[0]);
      }
      if (event.key === 'ArrowRight') {
        const child = commits.find(entry => entry.parents.includes(commit.hash));
        if (child) { event.preventDefault(); jump(child.hash); }
      }
    }
    if (!search.available) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
      event.preventDefault(); input.current?.focus({ cursor: 'all' });
    } else if (event.key === 'F2' && commit.parents.length < 2) {
      const prompt = historyTarget(panel, commit, 'reword');
      if (prompt.branch) { event.preventDefault(); setTarget(prompt); }
    } else if (event.altKey && event.key === 'Enter') {
      event.preventDefault(); onAction(commit, 'details');
    }
  };
  return <><GitHistoryRepository panel={panel} connected={connected} />
    {search.available
      ? <HistorySearch inputRef={input} search={search} disabled={panel.busy || !connected}>{menu}</HistorySearch>
      : <div className="gt-search"><div className="gt-search-bar gt-view-only">{menu}</div></div>}
    {options.notPicked && metadata && !filteredBranch &&
      <p className="git-notice">{t('client.gitTimeline.pickHint')}</p>}
    {comparison?.error && <p role="alert" className="git-error">{displayError(comparison.error)}</p>}
    {backup && backup.root === panel.historyRepository && <button type="button" className="gt-backup"
      onClick={() => { void search.jump(backup.hash); setBackup(undefined); }}>
      {t('client.gitTimeline.backup', { hash: backup.hash.slice(0, 10) })}</button>}
    {target && target.root === panel.historyRepository && <HistoryDialog target={target} panel={panel}
      close={() => setTarget(undefined)} completed={hash => {
        if (hash) setBackup({ root: target.root, hash });
        setTarget(undefined);
      }} />}
    <div className="git-history" style={HISTORY_STYLE} ref={pagination.list} onScroll={pagination.onScroll}
      data-author={options.authorColumn} data-date={options.dateColumn} data-hash={options.hashColumn}>
      {panel.changes && !visible.busy && !commits.length && !result?.error &&
        <p className="git-notice">{t(result ? 'client.gitTimeline.noMatches' : 'client.git.noCommitsYet')}</p>}
      {graph.rows.map(row => <HistoryRow key={`${row.commit.repository ?? ''}:${row.commit.hash}`} row={row}
        panel={panel} connected={connected} options={options} dateFormat={dateFormat} unpicked={comparison?.hashes}
        navigation={navigation} onPatch={onPatch} onKeyDown={event => keyDown(event, row.commit)}
        onAction={command => onAction(row.commit, command)} />)}
      <div ref={pagination.end} className="git-history-end">
        {hasMore && pagination.loadingMore && <span role="status">{t("client.projectBrowser.loading")}</span>}
        {hasMore && pagination.failed && <button type="button" className="git-more"
          disabled={panel.busy || !connected} onClick={pagination.retry}>{t("client.terminal.retry")}</button>}
      </div>
    </div>
  </>;
}
