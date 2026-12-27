import { GitContextMenu } from './GitContextMenu';
import { Copy, FileDown, FileDiff, FilePenLine, GitBranchPlus, GitCommitHorizontal, GitCompareArrows,
  GitPullRequestArrow, History, Info, ListRestart, Pin, RotateCcw, Tag, Undo2 } from 'lucide-react';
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
    { key: 'details', label: t('client.gitTimeline.details'), icon: <Info size={16} />, disabled },
    { key: 'compareLocal', label: t('client.gitTimeline.compareLocal'), icon: <FileDiff size={16} />, disabled },
    ...(base && base.hash !== commit.hash ? [{ key: 'compareBase', disabled, icon: <GitCompareArrows size={16} />,
      label: t('client.gitTimeline.compareTo', { hash: base.hash.slice(0, 8) }) }] : []),
    { key: 'selectBase', label: t('client.gitTimeline.selectBase'), disabled,
      icon: <Pin size={16} />, onClick: () => panel.timeline.setBase(commit) },
    { type: 'divider' },
    ...(panel.syncClient ? [
      { key: 'createBranch', label: t('client.gitTimeline.createBranch'), disabled,
        icon: <GitBranchPlus size={16} />, onClick: () => panel.requestSync('createBranch', location) },
      { key: 'createTag', label: t('client.gitTimeline.createTag'), disabled,
        icon: <Tag size={16} />, onClick: () => panel.requestSync('createTag', location) },
    ] : []),
    { key: 'cherryPick', label: t('client.gitTimeline.cherryPick'), icon: <GitPullRequestArrow size={16} />,
      disabled: writeDisabled },
    { key: 'revert', label: t('client.gitTimeline.revert'), icon: <RotateCcw size={16} />, disabled: writeDisabled },
    { key: 'undo', label: t('client.gitTimeline.undo'), icon: <History size={16} />,
      disabled: writeDisabled || repository?.head !== commit.hash },
    { key: 'reword', label: t('client.gitTimeline.reword'), icon: <FilePenLine size={16} />,
      disabled: writeDisabled || commit.parents.length > 1 },
    { key: 'rebase', label: t('client.gitTimeline.rebase'), icon: <ListRestart size={16} />,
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
      { key: 'copy', label: t("client.git.copyRevisionNumber"), icon: <Copy size={16} /> },
      { key: 'patch', label: t("client.git.createPatch"), icon: <FileDown size={16} />, disabled: disabled || !onPatch },
      { type: 'divider' },
      ...(panel.timeline.available && onAction ? timelineItems(commit, panel, disabled) ?? [] : []),
      { key: 'checkout', label: t("client.git.checkoutRevision"), icon: <GitCommitHorizontal size={16} />,
        disabled: mutationDisabled },
      { type: 'divider' },
      { key: 'reset', label: t("client.git.resetCurrentBranchToHere"), icon: <Undo2 size={16} />,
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
