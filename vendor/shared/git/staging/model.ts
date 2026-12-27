import type { GitChange, GitCommitRequest, GitRepositoryEntry } from '../../remote-chat/gitTypes';
import type { RemoteGit } from '../../remote-chat/useRemoteGit';
import { fileOwner, localPath } from '../../remote-chat/gitWorkspaceModel';
import {
  hasStaged, hasUnstaged, localSelection, type CommitPreview, type StagingRequest,
} from '../../remote-chat/gitExtras/staging';

export type ChosenFile = GitCommitRequest['files'][number];
export interface Group {
  entry: GitRepositoryEntry;
  head: string | null;
  files: ChosenFile[];
}

export function fileGroups(panel: RemoteGit, files: ChosenFile[]) {
  const state = panel.changes;
  if (!state) throw new Error('client.gitStaging.unavailable');
  const entries = state.repositories ?? [{ root: state.root, path: '', available: true }];
  const byRoot = new Map<string, Group>();
  const versions = new Map(state.files.map(file => [file.path, file.version]));
  for (const { path, version } of files) {
    if (versions.get(path) !== version) throw new Error('client.gitStaging.stalePreview');
    const entry = fileOwner(entries, path);
    const owner = state.workspaces?.find(workspace => workspace.root === entry.root) ?? state;
    if (entry.root !== owner.root || !entry.available) throw new Error('client.gitStaging.unavailable');
    let group = byRoot.get(entry.root);
    if (!group) {
      group = { entry, head: owner.head, files: [] };
      byRoot.set(entry.root, group);
    }
    group.files.push({ path: localPath(entry, path), version });
  }
  return [...byRoot.values()];
}

export function targetFile(panel: RemoteGit, file: ChosenFile) {
  const [group] = fileGroups(panel, [file]);
  return { root: group.entry.root, snapshot: { head: group.head, file: group.files[0] } };
}

export function stagingRequest(panel: RemoteGit, root: string, request: StagingRequest) {
  if (!panel.stagingAvailable || !panel.client.staging) throw new Error('client.gitStaging.unavailable');
  return panel.client.staging(root, request);
}

export function stageable(files: GitChange[], action: 'stage' | 'unstage') {
  return files.filter(file => !file.conflict && !file.submodule
    && (action === 'stage' ? hasUnstaged(file) : hasStaged(file)));
}

export function changeStaging(panel: RemoteGit, files: GitChange[], action: 'stage' | 'unstage') {
  const picked = stageable(files, action);
  return panel.runGitTask(async () => {
    for (const { entry, head, files } of fileGroups(panel, picked)) {
      const result = await stagingRequest(panel, entry.root, { action, head, files });
      if (result.kind !== 'done') throw new Error('client.gitStaging.unavailable');
    }
  }, action === 'stage' ? 'client.gitStaging.staged' : 'client.gitStaging.unstaged');
}

export type PreviewGroup = CommitPreview & { entry: GitRepositoryEntry };

export async function previewCommit(panel: RemoteGit) {
  const input = panel.commitSnapshot();
  if (!input.selection || !input.files.length) throw new Error('client.gitStaging.stalePreview');
  const groups = fileGroups(panel, input.files);
  if (input.selection.amend && (groups.length !== 1 || (groups[0].entry.path && !groups[0].entry.independent))) {
    throw new Error('client.gitStaging.amendOne');
  }
  const previews: PreviewGroup[] = [];
  for (const { entry, head, files } of groups) {
    const result = await stagingRequest(panel, entry.root, { action: 'preview', head, files,
      selection: localSelection(input.selection, entry, files) });
    if (result.kind !== 'preview') throw new Error('client.gitStaging.unavailable');
    previews.push({ ...result, entry });
  }
  return previews;
}

export function openingScope(panel: RemoteGit, file: GitChange) {
  return panel.activePart(file)?.scope ?? (hasStaged(file) ? 'staged' : 'unstaged');
}
