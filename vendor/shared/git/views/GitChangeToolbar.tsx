import { Checkbox } from 'antd';
import { GitIcon } from './GitIcon';
import { selectionState } from '../../remote-chat/gitFiles';
import type { GitFileRow } from '../../remote-chat/useGitFileList';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { t } from '../../localization/browserClient';
import { StagingActions } from '../staging/StagingActions';
import { label, type Page } from '../workspace/model';

export interface ChangesProps {
  panel: RemoteGit; connected: boolean; desktop?: boolean; active?: boolean;
  openTool?: (page: Page) => void;
  onRefresh?: () => void;
}

function SelectAll({ panel }: { panel: RemoteGit }) {
  const files = panel.changes?.files ?? [];
  const all = selectionState(files, panel.selected);
  const partial = panel.stagingAvailable && files.some(file => panel.activePart(file));
  const count = Object.keys(panel.selected).length;
  const selection = t('client.git.filesSelected', { count });
  return <div className="git-select-all" title={t('client.projectBrowser.selectAll')}>
    <Checkbox aria-label={t('client.projectBrowser.selectAll')} disabled={panel.busy || !files.some(f => !f.conflict)}
      checked={all === true && !partial} indeterminate={all === 'mixed' || partial} onChange={panel.selectAll} />
    {count > 0 && <span aria-label={selection} title={selection}>{count}</span>}
  </div>;
}

export function GitChangeToolbar(props: ChangesProps & {
  revision: { expand: () => void; collapse: () => void };
  focused?: GitFileRow; showDiff: () => void;
}) {
  const { panel, connected, openTool, onRefresh, focused, showDiff, revision } = props;
  const list = panel.fileList;
  const files = panel.changes?.files ?? [];
  const disabled = panel.busy || !connected;
  const locked = disabled || !files.length;
  const rollbackDisabled = locked || !Object.keys(panel.selected).length
    || files.some(file => file.conflict || (file.submodule && panel.selected[file.path]));
  const tree = list.mode === 'tree';
  const view = t(tree ? 'client.git.flat' : 'client.git.folders');
  const refresh = () => { panel.setDetail(null); onRefresh?.(); void panel.refresh(); };
  return <div className="git-change-tools" role="group" aria-label={t('client.git.fileView')}>
    {list.compact && <>
      <button type="button" className="git-icon" title={t('client.git.refreshGit')}
        aria-label={t('client.git.refreshGit')} disabled={disabled} onClick={refresh}>
        <GitIcon name="refresh" />
      </button>
      <button type="button" className="git-icon" title={t('client.git.rollBackSelectedFiles')}
        aria-label={t('client.git.rollBackSelectedFiles')} disabled={rollbackDisabled}
        onClick={() => panel.requestFileAction('rollback')}><GitIcon name="rollback" /></button>
    </>}
    {openTool && <>
      <button type="button" className="git-icon" title={label('groups')} aria-label={label('groups')}
        aria-haspopup="dialog" disabled={disabled} onClick={() => openTool('groups')}><GitIcon name="move" /></button>
      <button type="button" className="git-icon" title={label('saves')} aria-label={label('saves')}
        aria-haspopup="dialog" disabled={disabled} onClick={() => openTool('saves')}><GitIcon name="shelve" /></button>
    </>}
    {!panel.changes?.repositories?.length && <button type="button" className="git-icon git-mode"
      title={view} aria-label={view} aria-pressed={!tree} onClick={() => list.setMode(tree ? 'flat' : 'tree')}>
      <GitIcon name="eye" />
    </button>}
    <span className="git-divider" />
    <button type="button" className="git-icon" title={t('client.gitStaging.showDiff')}
      aria-label={t('client.gitStaging.showDiff')} disabled={disabled || focused?.kind !== 'file'}
      onClick={showDiff}><GitIcon name="locate" /></button>
    <button type="button" className="git-icon" title={t('client.gitStaging.expandAll')}
      aria-label={t('client.gitStaging.expandAll')} disabled={!files.length}
      onClick={() => { list.expandAll(); revision.expand(); }}><GitIcon name="expand" /></button>
    <button type="button" className="git-icon" title={t('client.gitStaging.collapseAll')}
      aria-label={t('client.gitStaging.collapseAll')} disabled={!files.length}
      onClick={() => { list.collapseAll(); revision.collapse(); }}><GitIcon name="collapse" /></button>
    {panel.stagingAvailable && !panel.changes?.integration && files.length > 0
      && <StagingActions panel={panel} connected={connected} />}
    <SelectAll panel={panel} />
  </div>;
}
