import { displayText } from '../../localization/browserClient';
import { GitContextMenu } from './GitContextMenu';
import { Archive, FileDiff, FileDown, FileMinus2, GitCommitHorizontal, ListChecks, Minus, Plus, Trash2, Undo2 }
  from 'lucide-react';
import type { ReactElement } from 'react';
import type { GitFileRow } from '../../remote-chat/useGitFileList';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';

import { deletableGitFiles, gitFileMenuLabels } from '../../remote-chat/gitMenu';
import { t } from '../../localization/browserClient';
import { changeStaging, openingScope, stageable } from '../staging/model';

export function GitFileMenu({ row, panel, connected, children }: {
  row: GitFileRow; panel: RemoteGit; connected: boolean; children: ReactElement;
}) {
  if (row.kind === 'area') return children;
  if (row.file?.conflict) return <GitContextMenu disabled={panel.busy || !connected}
    menu={{ items: [{ key: 'resolve', label: t('client.gitConflict.resolve') }],
      onClick: () => { void panel.openConflict(row.path); } }}>{children}</GitContextMenu>;
  const labels = gitFileMenuLabels(row.kind === 'folder');
  const deletable = deletableGitFiles(row.files);
  const disabled = !row.files.length || panel.busy || !connected || panel.changes?.files.some(item => item.conflict);
  const staging = panel.stagingAvailable && !panel.changes?.integration;
  const review = staging && row.kind === 'file' && row.file && !row.file.submodule;
  const tools = review && panel.client.workspace && panel.repository?.syncVersion === 1;
  return <GitContextMenu disabled={disabled} overlayClassName="git-file-context-menu"
    align={{ offset: [0, 0], overflow: { adjustX: true, adjustY: true, shiftX: true, shiftY: true } }}
    menu={{ items: [
      ...(review ? [{ key: 'review', label: t('client.gitStaging.review'), icon: <FileDiff size={16} /> }] : []),
      ...(staging ? [
        { key: 'stage', label: t('client.gitStaging.stage'), icon: <Plus size={16} />,
          disabled: !stageable(row.files, 'stage').length },
        { key: 'unstage', label: t('client.gitStaging.unstage'), icon: <Minus size={16} />,
          disabled: !stageable(row.files, 'unstage').length },
        { type: 'divider' as const },
      ] : []),
      { key: 'commit', label: displayText(labels.commit),
        icon: <GitCommitHorizontal size={16} /> },
      ...(tools ? [
        { key: 'groups', label: t('client.gitExtras.groups'), icon: <ListChecks size={16} /> },
        { key: 'saves', label: t('client.gitExtras.saves'), icon: <Archive size={16} /> },
        { key: 'patches', label: t('client.gitExtras.patches'), icon: <FileDown size={16} /> },
        ...(row.file?.status === '??' ? [
          { key: 'ignore', label: t('client.gitExtras.ignore'), icon: <FileMinus2 size={16} /> },
        ] : []),
      ] : []),
      { key: 'rollback', label: displayText(labels.rollback), icon: <Undo2 size={16} />,
        disabled: row.files.some(file => file.submodule) },
      { type: 'divider' },
      { key: 'delete', label: displayText(labels.delete), icon: <Trash2 size={16} />,
        danger: true, disabled: !deletable.length },
    ], onClick: ({ key }) => {
      if (key === 'stage' || key === 'unstage') void changeStaging(panel, row.files, key);
      if (key === 'review' && row.file) panel.setStagingReview({ path: row.path, scope: openingScope(panel, row.file) });
      if (row.file && (key === 'saves' || key === 'patches' || key === 'groups' || key === 'ignore')) {
        panel.setFileTool({ page: key, path: row.path, version: row.file.version });
      }
      if (key === 'commit' || key === 'rollback') panel.requestFileAction(key, row.files);
      if (key === 'delete') panel.requestFileAction(key, deletable);
    } }}>{children}</GitContextMenu>;
}
