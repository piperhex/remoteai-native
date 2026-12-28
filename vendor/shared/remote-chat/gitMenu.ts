import type { GitChange, GitDeleteEffect, GitResetMode } from './gitTypes';
import { hasStaged } from './gitExtras/staging';

export const GIT_LONG_PRESS_MS = 500;

export function gitFileMenuLabels(folder: boolean) {
  return {
    commit: folder ? "client.git.commitChangesInFolder" : "client.git.commitThisFile",
    rollback: folder ? "client.git.rollBackChangesInFolder" : "client.git.rollBackThisFile",
    delete: folder ? "client.git.deleteChangedFilesInFolder" : "client.git.deleteFile",
  };
}

export function deletableGitFiles(files: GitChange[]) {
  return files.filter(file => !file.submodule && file.status[1] !== 'D' && file.status !== 'D ');
}

export const gitDeleteLabels = {
  unstage: 'client.gitStaging.deleteUnstage',
  keep: 'client.gitStaging.deleteKeep',
} as const;

/** Capture the effects with the confirmation snapshot. Older hosts always keep the index. */
export function gitDeleteEffects(changes: GitChange[], files: Pick<GitChange, 'path' | 'version'>[]) {
  const selected = new Map(files.map(file => [file.path, file.version]));
  const effects = new Map<string, GitDeleteEffect>();
  for (const file of changes) {
    if (selected.get(file.path) !== file.version || !hasStaged(file)) continue;
    const unstage = file.unstageOnDelete && file.status === 'A ' && !file.submodule;
    effects.set(file.path, unstage ? 'unstage' : 'keep');
  }
  return effects.size ? effects : undefined;
}

export const GIT_RESET_MODES: { value: GitResetMode; label: string; description: string }[] = [
  { value: 'soft', label: "client.git.keepChangesStagedSoft", description: "client.git.keepFilesAndTheIndexChangesFromRemovedCommitsStay" },
  { value: 'mixed', label: "client.git.keepChangesUnstagedMixed", description: "client.git.keepFilesAndLeaveDifferencesFromTheTargetCommitUnstaged" },
  { value: 'hard', label: "client.git.discardChangesHard",
    description: "client.git.restoreFilesAndTheIndexToThisCommitUncommittedChanges" },
  { value: 'keep', label: "client.git.keepUncommittedChangesKeep", description: "client.git.keepUncommittedChangesStopIfTheyConflictWithTheTarget" },
];
