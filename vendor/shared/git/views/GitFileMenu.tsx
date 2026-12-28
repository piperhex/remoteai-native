import { displayText } from '../../localization/browserClient';
import { GitContextMenu } from './GitContextMenu';
import { GitIcon } from './GitIcon';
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
      ...(review ? [{ key: 'review', label: t('client.gitStaging.review'), icon: <GitIcon name="diff" /> }] : []),
      ...(staging ? [
        { key: 'stage', label: t('client.gitStaging.stage'), icon: <GitIcon name="add" />,
          disabled: !stageable(row.files, 'stage').length },
        { key: 'unstage', label: t('client.gitStaging.unstage'), icon: <GitIcon name="remove" />,
          disabled: !stageable(row.files, 'unstage').length },
        { type: 'divider' as const },
      ] : []),
      { key: 'commit', label: displayText(labels.commit),
        icon: <GitIcon name="commit" /> },
      ...(tools ? [
        { key: 'groups', label: t('client.gitExtras.groups'), icon: <GitIcon name="move" /> },
        { key: 'saves', label: t('client.gitExtras.saves'), icon: <GitIcon name="shelve" /> },
        { key: 'patches', label: t('client.gitExtras.patches'), icon: <GitIcon name="patch" /> },
        ...(row.file?.status === '??' ? [
          { key: 'ignore', label: t('client.gitExtras.ignore'), icon: <GitIcon name="ignore" /> },
        ] : []),
      ] : []),
      { key: 'rollback', label: displayText(labels.rollback), icon: <GitIcon name="rollback" />,
        disabled: row.files.some(file => file.submodule) },
      { type: 'divider' },
      { key: 'delete', label: displayText(labels.delete), icon: <GitIcon name="trash" />,
        danger: true, disabled: !deletable.length },
    ], onClick: ({ key }) => {
      if (key === 'stage' || key === 'unstage') void changeStaging(panel, row.files, key);
      if (key === 'review' && row.file) {
        panel.setStagingReview({ path: row.path, scope: openingScope(panel, row.file) });
      }
      if (row.file && (key === 'saves' || key === 'patches' || key === 'groups' || key === 'ignore')) {
        panel.setFileTool({ page: key, path: row.path, version: row.file.version });
      }
      if (key === 'commit' || key === 'rollback') panel.requestFileAction(key, row.files);
      if (key === 'delete') panel.requestFileAction(key, deletable);
    } }}>{children}</GitContextMenu>;
}
