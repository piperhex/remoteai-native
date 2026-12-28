import { Checkbox } from 'antd';
import { GitIcon } from './GitIcon';
import { displayError, t } from '../../localization/browserClient';
import { selectionState } from '../../remote-chat/gitFiles';
import type { GitFileRow } from '../../remote-chat/useGitFileList';
import { GitChangeToolbar, type ChangesProps } from './GitChangeToolbar';
import { GitChangeLabel } from './GitChangeLabel';
import { GitFileMenu } from './GitFileMenu';
import { GitCommitForm } from './GitCommitForm';
import { GitConflicts } from './GitConflicts';
import { GitVirtualList } from './GitVirtualList';
import { useGitTreeNavigation } from './useGitTreeNavigation';
import { StagingReview } from '../staging/StagingReview';
import { useGitCommitFiles } from '../../remote-chat/useGitCommitFiles';
import { useCommitDefaults } from '../staging/useCommitDefaults';
import { RevisionFile, useRevisionTree, type RevisionRow } from './GitRevisionTree';
import '../staging/staging.less';
import './gitChanges.less';

const rowKey = (row: GitFileRow | RevisionRow) => row.id;

export function GitChanges(props: ChangesProps) {
  const { panel, connected } = props;
  const tree = useGitTreeNavigation(panel, connected);
  const enabled = connected && props.active !== false && !panel.changes?.integration;
  const defaults = useCommitDefaults(panel, enabled);
  const head = defaults.canAmend && panel.commitOptions.amend ? defaults.head ?? undefined : undefined;
  const previous = useGitCommitFiles(panel.client, defaults.root, head, enabled);
  const title = defaults.options?.messages[0]?.split('\n', 1)[0] || t('client.gitStaging.lastCommit');
  const revision = useRevisionTree(previous.files, title);
  const rows = head ? [...panel.fileList.rows, ...revision.rows] : panel.fileList.rows;
  const viewRevision = (path: string) => {
    if (head) panel.setDetail({ kind: 'diff', path, title: `${path} · ${head.slice(0, 8)}`,
      amend: { hash: head, repository: defaults.root } });
  };
  return <>
    <GitConflicts panel={panel} connected={connected} />
    <GitChangeToolbar {...props} focused={tree.focused} showDiff={() => tree.open(tree.focused)}
      revision={revision} />
    {panel.stagingReview && <StagingReview panel={panel} connected={connected} />}
    {previous.error && <p className="git-error" role="alert">{displayError(previous.error)}</p>}
    <GitVirtualList items={rows} itemKey={rowKey} role="tree" focusRequest={tree.request}
      label={t('client.git.gitRepository')} className="git-change-tree"
      empty={panel.changes && <p className="git-notice">{t('client.git.thereAreNoUncommittedChanges')}</p>}>
      {row => row.kind === 'revision'
        ? <RevisionFile row={row} toggle={revision.toggle} disabled={!enabled || panel.busy} view={viewRevision} />
        : <GitRow {...props} row={row} tree={tree} />}
    </GitVirtualList>
    {!panel.changes?.integration && <GitCommitForm panel={panel} defaults={defaults}
      active={props.active} connected={connected} />}
  </>;
}

function groupName(row: GitFileRow) {
  if (row.id === 'changes') return t('client.git.changes');
  if (row.area.id === 'untracked') return t('client.gitStaging.unversioned');
  return t(row.area.label);
}

function GitRow({ row, panel, connected, desktop, tree }: ChangesProps & {
  row: GitFileRow; tree: ReturnType<typeof useGitTreeNavigation>;
}) {
  const checked = selectionState(row.files, panel.selected);
  const partial = panel.stagingAvailable && row.files.some(file => panel.activePart(file));
  const area = row.kind === 'area';
  const expandable = row.kind !== 'file';
  const name = area ? groupName(row) : row.path;
  const title = expandable ? name : `${name} · ${t(row.area.label)}`;
  const selected = tree.focused?.id === row.id;
  const focus = () => tree.setCursor(row.id);
  const open = () => tree.open(row);
  const disabled = panel.busy || (!expandable && !connected);
  const toggle = t('client.git.expandOrCollapse', { path: name });
  return <GitFileMenu row={row} panel={panel} connected={connected}>
    <div className={`git-file git-file-${row.kind}`} data-area={area ? row.id : row.area.id}
      role="treeitem" aria-level={row.depth + 1} aria-expanded={expandable ? !row.collapsed : undefined}
      aria-selected={tree.cursor === row.id} onContextMenu={focus} onFocus={focus}
      style={{ paddingInlineStart: `calc(.2em + min(${row.depth * 1.5}em, 28%))` }}>
      <span className="git-tree-chevron" aria-hidden onClick={() => { if (expandable) { focus(); open(); } }}>
        {expandable && (row.collapsed ? <GitIcon name="right" /> : <GitIcon name="down" />)}
      </span>
      <Checkbox aria-label={t('client.git.select', { path: name })} checked={checked === true && !partial}
        indeterminate={checked === 'mixed' || partial} disabled={panel.busy || !row.files.some(file => !file.conflict)}
        onChange={() => { focus(); panel.selectFiles(row.files); }} />
      <button type="button" className="git-file-button" data-git-focus tabIndex={selected ? 0 : -1}
        aria-label={expandable ? toggle : t('client.git.view', { path: name })} title={title}
        aria-expanded={expandable ? !row.collapsed : undefined} disabled={disabled}
        onKeyDown={event => tree.keyDown(event, row)}
        onClick={event => {
          focus();
          const touch = (event.nativeEvent as PointerEvent).pointerType === 'touch';
          if (expandable || !desktop || touch || event.detail === 0) open();
        }}
        onDoubleClick={desktop && !expandable ? open : undefined}>
        <GitChangeLabel row={row} panel={panel} heading={name} />
      </button>
      {row.file?.conflict && <button type="button" className="git-conflict-entry"
        disabled={disabled} onClick={() => void panel.openConflict(row.path)}>
        {t('client.gitConflict.resolve')}</button>}
    </div>
  </GitFileMenu>;
}
