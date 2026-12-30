import type { CSSProperties, KeyboardEvent } from 'react';
import { Graph, EdgeLinks } from './HistoryEdges';
import type { HistoryNavigation } from './useHistoryNavigation';
import { hasHead, type GraphRow } from '../../remote-chat/gitGraph';
import type { GitCommit } from '../../remote-chat/gitTypes';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { GitCommitMenu } from '../views/GitCommitMenu';
import { HistoryReferences } from './HistoryReferences';
import type { HistoryCommand } from './historyActions';
import type { LogOptions } from './logOptions';

interface RowProps {
  panel: RemoteGit;
  connected: boolean;
  row: GraphRow;
  options: LogOptions;
  dateFormat: Intl.DateTimeFormat;
  unpicked?: Set<string>;
  onPatch?: (commit: GitCommit) => Promise<void>;
  onAction: (command: HistoryCommand) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  navigation: HistoryNavigation;
}

function CommitText({ panel, row: { commit }, options, dateFormat }: RowProps) {
  const timestamp = options.commitTimestamp && commit.commitDate || commit.date;
  const date = new Date(timestamp);
  return <span className="git-history-text">
    <span className="git-history-summary">
      <strong title={commit.subject}>{commit.subject}</strong>
      <HistoryReferences commit={commit} remotes={panel.repository?.remotes ?? []} options={options} />
    </span>
    {options.authorColumn && <small className="git-history-author" title={commit.author}>{commit.author}</small>}
    {options.dateColumn && <time dateTime={timestamp} title={timestamp}>
      {Number.isNaN(date.getTime()) ? timestamp : dateFormat.format(date)}
    </time>}
    {options.hashColumn && <small className="git-history-hash" title={commit.hash}>{commit.hash.slice(0, 8)}</small>}
  </span>;
}

export function HistoryRow(props: RowProps) {
  const { row, options, panel, connected, onPatch, onAction, onKeyDown, unpicked, navigation } = props;
  const { commit } = row;
  const muted = (options.mergeCommits && commit.parents.length > 1) || (!!unpicked && !unpicked.has(commit.hash));
  return <div className="git-history-entry" style={{ '--gt-width': row.width + 'px' } as CSSProperties}>
    <GitCommitMenu commit={commit} panel={panel} connected={connected} onPatch={onPatch} onAction={onAction}>
      <button type="button" className="git-history-row" aria-pressed={panel.detail?.commit?.hash === commit.hash}
        data-jump={navigation.selectedHash === commit.hash} data-hash={commit.hash}
        data-head={hasHead(commit)} data-current={options.currentBranch && row.current}
        data-muted={muted} data-mine={options.myCommits && !!commit.isMine} onKeyDown={onKeyDown}
        disabled={!connected || panel.busy} onClick={() => {
          navigation.clear();
          panel.setDetail({ kind: 'files', commit });
        }}>
        <Graph row={row} />
        <CommitText {...props} />
      </button>
    </GitCommitMenu>
    <EdgeLinks row={row} panel={panel} navigation={navigation}
      dateFormat={props.dateFormat} commitTimestamp={options.commitTimestamp} />
  </div>;
}
