import type { GitCommit } from '../../remote-chat/gitTypes';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import type { TimelineMode } from '../../remote-chat/gitExtras/timeline';

export type HistoryCommand = TimelineMode | 'details' | 'compareLocal' | 'compareBase';
export interface HistoryTarget {
  command: HistoryCommand;
  root: string;
  commit: GitCommit;
  head: string | null;
  branch: string | null;
  base?: GitCommit;
}

export function commitRepository(panel: RemoteGit, commit: GitCommit) {
  const state = panel.changes;
  if (!state || !commit.repository || commit.repository === state.root) {
    return state?.workspaces?.[0] ?? state;
  }
  return state.workspaces?.find(item => item.root === commit.repository);
}

export function historyTarget(panel: RemoteGit, commit: GitCommit, command: HistoryCommand): HistoryTarget {
  const state = commitRepository(panel, commit);
  return {
    command, root: commit.repository ?? panel.historyRepository, commit,
    head: state?.head ?? null, branch: state?.branch ?? null, base: panel.timeline.base,
  };
}

export const actionLabels = {
  details: 'client.gitTimeline.details',
  compareLocal: 'client.gitTimeline.compareLocal',
  compareBase: 'client.gitTimeline.compare',
  cherryPick: 'client.gitTimeline.cherryPick',
  revert: 'client.gitTimeline.revert',
  undo: 'client.gitTimeline.undo',
  reword: 'client.gitTimeline.reword',
  rebase: 'client.gitTimeline.rebase',
} as const;

export const actionHints = {
  cherryPick: 'client.gitTimeline.cherryPickHint',
  revert: 'client.gitTimeline.revertHint',
  undo: 'client.gitTimeline.undoHint',
  reword: 'client.gitTimeline.rewordHint',
  rebase: 'client.gitTimeline.rebaseHint',
} as const;
