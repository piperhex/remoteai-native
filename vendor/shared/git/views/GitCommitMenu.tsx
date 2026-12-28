import { GitContextMenu } from './GitContextMenu';
import { GitIcon } from './GitIcon';
import type { MenuProps } from 'antd';
import type { ReactElement } from 'react';
import type { GitCommit } from '../../remote-chat/gitTypes';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { copyText } from '../../clipboardFeedback';
import { t } from '../../localization/browserClient';
import { commitRepository, type HistoryCommand } from '../timeline/historyActions';
import './gitRevision.css';

function timelineItems(commit: GitCommit, panel: RemoteGit, disabled: boolean): MenuProps['items'] {
  const { base } = panel.timeline;
  const repository = commitRepository(panel, commit);
  const writeDisabled = disabled || !repository?.branch || !!repository.integration;
  const location = { root: commit.repository ?? panel.cwd, commit: commit.hash };
  return [
    { key: 'details', label: t('client.gitTimeline.details'), icon: <GitIcon name="info" />, disabled },
    { key: 'compareLocal', label: t('client.gitTimeline.compareLocal'), icon: <GitIcon name="diff" />, disabled },
    ...(base && base.hash !== commit.hash ? [{ key: 'compareBase', disabled, icon: <GitIcon name="move" />,
      label: t('client.gitTimeline.compareTo', { hash: base.hash.slice(0, 8) }) }] : []),
    { key: 'selectBase', label: t('client.gitTimeline.selectBase'), disabled,
      icon: <GitIcon name="pin" />, onClick: () => panel.timeline.setBase(commit) },
    { type: 'divider' },
    ...(panel.syncClient ? [
      { key: 'createBranch', label: t('client.gitTimeline.createBranch'), disabled,
        icon: <GitIcon name="branch" />, onClick: () => panel.requestSync('createBranch', location) },
      { key: 'createTag', label: t('client.gitTimeline.createTag'), disabled,
        icon: <GitIcon name="tag" />, onClick: () => panel.requestSync('createTag', location) },
    ] : []),
    { key: 'cherryPick', label: t('client.gitTimeline.cherryPick'), icon: <GitIcon name="cherryPick" />,
      disabled: writeDisabled },
    { key: 'revert', label: t('client.gitTimeline.revert'), icon: <GitIcon name="revert" />, disabled: writeDisabled },
    { key: 'undo', label: t('client.gitTimeline.undo'), icon: <GitIcon name="recent" />,
      disabled: writeDisabled || repository?.head !== commit.hash },
    { key: 'reword', label: t('client.gitTimeline.reword'), icon: <GitIcon name="edit" />,
      disabled: writeDisabled || commit.parents.length > 1 },
    { key: 'rebase', label: t('client.gitTimeline.rebase'), icon: <GitIcon name="rebase" />,
      disabled: writeDisabled || commit.parents.length > 1 },
    { type: 'divider' },
  ];
}

export function GitCommitMenu({ commit, panel, connected, onPatch, onAction, children }: {
  commit: GitCommit; panel: RemoteGit; connected: boolean; onPatch?: (commit: GitCommit) => Promise<void>;
  onAction?: (command: HistoryCommand) => void;
  children: ReactElement;
}) {
  const disabled = !connected || panel.busy;
  const repository = panel.changes?.workspaces?.find(state => state.root === commit.repository) ?? panel.changes;
  const mutationDisabled = disabled || !repository || repository.files.some(file => file.conflict);
  return <GitContextMenu overlayClassName="git-commit-context-menu"
    align={{ offset: [0, 0], overflow: { adjustX: true, adjustY: true, shiftX: true, shiftY: true } }}
    overlayStyle={panel.timeline.available ? { minWidth: 'min(15em, calc(100vw - 24px))' } : undefined}
    menu={{ items: [
      { key: 'copy', label: t("client.git.copyRevisionNumber"), icon: <GitIcon name="copy" /> },
      { key: 'patch', label: t("client.git.createPatch"), icon: <GitIcon name="patch" />,
        disabled: disabled || !onPatch },
      { type: 'divider' },
      ...(panel.timeline.available && onAction ? timelineItems(commit, panel, disabled) ?? [] : []),
      { key: 'checkout', label: t("client.git.checkoutRevision"), icon: <GitIcon name="commit" />,
        disabled: mutationDisabled },
      { type: 'divider' },
      { key: 'reset', label: t("client.git.resetCurrentBranchToHere"), icon: <GitIcon name="rollback" />,
        disabled: mutationDisabled || !repository?.branch },
    ], onClick: ({ key }) => {
      if (key === 'copy') void copyText(t("client.git.revisionNumber"), commit.hash);
      else if (key === 'patch' && onPatch) {
        void panel.performHistoryAction(() => onPatch(commit), '已加入下载管理。');
      } else if (key === 'checkout' || key === 'reset') panel.requestRevisionAction(key, commit);
      else if (key === 'details' || key === 'compareLocal' || key === 'compareBase'
        || key === 'cherryPick' || key === 'revert' || key === 'undo' || key === 'reword' || key === 'rebase') {
        onAction?.(key);
      }
    } }}>{children}</GitContextMenu>;
}
