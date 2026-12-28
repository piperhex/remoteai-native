import { useMemo } from 'react';
import type { GitCommitFile } from '../../remote-chat/gitTypes';
import { t } from '../../localization/browserClient';
import { GitIcon } from '../views/GitIcon';
import { RevisionFile, type RevisionRow, useRevisionTree } from '../views/GitRevisionTree';
import { GitVirtualList } from '../views/GitVirtualList';

interface Props {
  files: GitCommitFile[]; active: string; selected: string[]; disabled: boolean;
  onSelect: (paths: string[]) => void; onView: (path: string) => void;
}

const rowKey = (row: RevisionRow) => row.id;

export function SavedFiles({ files, active, selected, disabled, onSelect, onView }: Props) {
  const tree = useRevisionTree(files);
  const selection = { selected: useMemo(() => new Set(selected), [selected]), change: onSelect };
  const expand = t('client.gitStaging.expandAll');
  const collapse = t('client.gitStaging.collapseAll');
  const preview = t('client.gitStaging.showDiff');
  const first = files[0]?.path;
  return <div className="git-saved-files">
    <div className="git-saved-file-tools">
      <button className="git-icon" type="button" title={preview} aria-label={preview}
        aria-pressed={!!active} disabled={!first || disabled}
        onClick={() => onView(active || first)}><GitIcon name="eye" /></button>
      <button className="git-icon" type="button" title={expand} aria-label={expand}
        onClick={tree.expand}><GitIcon name="expand" /></button>
      <button className="git-icon" type="button" title={collapse} aria-label={collapse}
        onClick={tree.collapse}><GitIcon name="collapse" /></button>
    </div>
    <GitVirtualList items={tree.rows} itemKey={rowKey} className="git-change-tree" role="tree"
      label={t('client.git.changedFiles', { count: files.length })}>
      {row => <RevisionFile row={row} toggle={tree.toggle} active={active} selection={selection} disabled={disabled}
        view={onView} />}
    </GitVirtualList>
  </div>;
}
