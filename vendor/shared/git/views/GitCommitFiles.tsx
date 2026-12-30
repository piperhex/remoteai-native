import { displayError, t } from '../../localization/browserClient';
import { Spin } from 'antd';
import { GitIcon } from './GitIcon';
import type { GitCommit, GitCommitFile } from '../../remote-chat/gitTypes';
import type { CommitFilesState } from '../../remote-chat/useGitCommitFiles';
import { RevisionFile, useRevisionTree, type RevisionRow } from './GitRevisionTree';
import { GitVirtualList } from './GitVirtualList';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { CommitDetails } from '../timeline/CommitDetails';

const fileKey = (row: RevisionRow) => row.id;

interface Props {
  panel: RemoteGit;
  commit: GitCommit; state: CommitFilesState; connected: boolean;
  onSelect: (file: GitCommitFile) => void; onBack: () => void;
}

export function GitCommitFiles({ commit, state, connected, onSelect, onBack, panel }: Props) {
  const tree = useRevisionTree(state.files);
  const changed = t('client.git.changedFiles', { count: state.files?.length ?? 0 });
  const expand = t('client.gitStaging.expandAll');
  const collapse = t('client.gitStaging.collapseAll');
  return <>
    <div className="git-history-file-tools">
      <button type="button" className="git-detail-title" onClick={onBack}
        title={t('client.git.backToHistory')} aria-label={t('client.git.backToHistory')}>
        <GitIcon name="back" /><span>{t('client.git.backToHistory')}</span>
      </button>
      {state.files && <><span>{changed}</span>
        <button type="button" className="git-icon" title={expand} aria-label={expand}
          onClick={tree.expand}><GitIcon name="expand" /></button>
        <button type="button" className="git-icon" title={collapse} aria-label={collapse}
          onClick={tree.collapse}><GitIcon name="collapse" /></button>
      </>}
    </div>
    <CommitDetails panel={panel} commit={commit} />
    {state.error && <><p role="alert" className="git-error">{displayError(state.error)}</p>
      <button type="button" className="git-more" disabled={!connected} onClick={state.retry}>{t("client.terminal.retry")}</button></>}
    {!state.files && !state.error && connected && <Spin />}
    {state.files && <GitVirtualList items={tree.rows} itemKey={fileKey} className="git-commit-files git-change-tree"
      role="tree" label={changed} empty={<p className="git-notice">{t('client.git.thisCommitHasNoFileChanges')}</p>}>
      {row => <RevisionFile row={row} toggle={tree.toggle} disabled={!connected} history
        view={() => { if (row.node.file) onSelect(row.node.file); }} />}
    </GitVirtualList>}
  </>;
}
