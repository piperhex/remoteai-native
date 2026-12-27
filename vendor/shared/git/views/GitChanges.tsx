import { Checkbox } from 'antd';
import { ChevronDown, ChevronRight, GitFork } from 'lucide-react';
import fileIcon from '../../remote-chat/assets/git-icons/file-v2.png';
import folderIcon from '../../remote-chat/assets/git-icons/folder-v2.png';
import { selectionState } from '../../remote-chat/gitFiles';
import type { GitFileRow } from '../../remote-chat/useGitFileList';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { gitAreaColors } from './gitTheme';
import { GitFileMenu } from './GitFileMenu';
import { GitCommitForm } from './GitCommitForm';
import { GitConflicts } from './GitConflicts';
import { GitVirtualList } from './GitVirtualList';
import { t } from '../../localization/browserClient';
import { openingScope } from '../staging/model';
import { StagingActions } from '../staging/StagingActions';
import { StagingReview } from '../staging/StagingReview';
import '../staging/staging.less';

const rowKey = (row: GitFileRow) => row.id;

export function GitChanges({ panel, connected }: { panel: RemoteGit; connected: boolean }) {
  const files = panel.changes?.files ?? [];
  const list = panel.fileList;
  const count = Object.keys(panel.selected).length;
  const all = selectionState(files, panel.selected);
  const partial = panel.stagingAvailable && files.some(file => panel.activePart(file));
  return <>
    <GitConflicts panel={panel} connected={connected} />
    <div className="git-selection"><Checkbox disabled={panel.busy || !files.some(file => !file.conflict)}
      checked={all === true && !partial} indeterminate={all === 'mixed' || partial}
      onChange={panel.selectAll}>{t("client.projectBrowser.selectAll")}</Checkbox>
      <span>{t("client.git.filesSelected", { count })}</span>
      {!panel.changes?.repositories?.length && <div className="git-view-toggle" aria-label={t("client.git.fileView")}>
        {(['tree', 'flat'] as const).map(mode => <button key={mode} type="button" aria-pressed={list.mode === mode}
          onClick={() => list.setMode(mode)}>{t(mode === 'tree' ? "client.git.folders" : "client.git.flat")}</button>)}
      </div>}</div>
    {panel.stagingAvailable && !panel.changes?.integration && files.length > 0 &&
      <StagingActions panel={panel} connected={connected} />}
    {panel.stagingReview && <StagingReview panel={panel} connected={connected} />}
    <GitVirtualList items={list.rows} itemKey={rowKey} role="tree" label={t('client.git.gitRepository')}
      empty={panel.changes && <p className="git-notice">{t("client.git.thereAreNoUncommittedChanges")}</p>}>
      {row => <GitRow row={row} panel={panel} connected={connected}
        onToggle={() => list.toggleFolder(row.id)} flat={list.mode === 'flat'} />}
    </GitVirtualList>
    {!panel.changes?.integration && <GitCommitForm panel={panel} />}
  </>;
}

function GitRow({ row, panel, connected, onToggle, flat }: {
  row: GitFileRow; panel: RemoteGit; connected: boolean; onToggle: () => void; flat: boolean;
}) {
  const checked = selectionState(row.files, panel.selected);
  const partial = panel.stagingAvailable && row.files.some(file => panel.activePart(file));
  const part = row.file && panel.activePart(row.file);
  const folder = row.kind === 'folder';
  const area = row.kind === 'area';
  const colors = gitAreaColors(row.area.id);
  return <GitFileMenu row={row} panel={panel} connected={connected}>
    <div className={`git-file git-file-${row.kind}`} data-area={row.area.id}
      role={area ? undefined : 'treeitem'} aria-level={area ? undefined : row.depth + 1}
      aria-expanded={folder ? !row.collapsed : undefined}
    style={{ color: colors.color, background: !area && checked === true ? colors.background : undefined }}>
    <Checkbox aria-label={t("client.git.select", { path: area ? t(row.area.label) : row.path })}
      checked={checked === true && !partial} indeterminate={checked === 'mixed' || partial}
      disabled={panel.busy || !row.files.some(file => !file.conflict)}
      onChange={() => panel.selectFiles(row.files)} />
    {area ? <strong><i className="git-area-dot" style={{ background: colors.color }} />
      {t(row.area.label)} <small style={{ background: colors.background }}>{row.files.length}</small></strong>
      : <button type="button" aria-label={folder ? t("client.git.expandOrCollapse", { path: row.path })
        : t("client.git.view", { path: row.path })} aria-expanded={folder ? !row.collapsed : undefined}
        disabled={panel.busy || (!folder && !connected)} title={row.path}
        style={{ marginLeft: Math.min(row.depth, 4) * 14 }}
        onClick={() => {
          if (folder) onToggle();
          else if (row.file?.conflict) void panel.openConflict(row.path);
          else if (panel.stagingAvailable && row.file && !row.file.submodule && !panel.changes?.integration) {
            panel.setStagingReview({ path: row.path, scope: openingScope(panel, row.file) });
          }
          else panel.setDetail({ kind: 'diff', path: row.path, title: row.path });
        }}>
        {!flat && <span className="git-tree-chevron">{folder && (row.collapsed
          ? <ChevronRight size={12} /> : <ChevronDown size={12} />)}</span>}
        {row.repository ? <GitFork size={16} aria-hidden="true" />
          : <img src={folder ? folderIcon : fileIcon} className="git-tree-icon" alt="" aria-hidden="true" />}
        <span className="git-file-name">{row.name}
          {part && <small>{t('client.gitStaging.partCount', { n: part.lines.length })}</small>}
          {flat && row.path !== row.name && <small>{row.path}</small>}
          {row.repository && !row.repository.available && <small>{t('client.git.thisFolderIsNotAGitRepository')}</small>}
          {row.file?.originalPath && <small>{row.file.originalPath} → {row.path}</small>}</span>
        <span className="git-status" style={{ background: folder ? undefined : colors.background }}>
          {folder ? row.files.length : row.file?.status.trim()}</span>
      </button>}
    {row.file?.conflict && <button type="button" className="git-conflict-entry"
      disabled={panel.busy || !connected} onClick={() => void panel.openConflict(row.path)}>
      {t('client.gitConflict.resolve')}</button>}
    </div></GitFileMenu>;
}
