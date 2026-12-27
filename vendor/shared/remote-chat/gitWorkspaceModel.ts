import type { GitChange, GitChanges, GitClient, GitRepositoryEntry } from './gitTypes';

export interface GitWorkspaceState { entry: GitRepositoryEntry; changes: GitChanges }
export interface ParentLink {
  path: string; parent: string; head: string | null; branch: string | null;
  index: string | null; child: string | null;
}
export const workspacePath = (entry: GitRepositoryEntry, path: string) => entry.path ? `${entry.path}/${path}` : path;
export const localPath = (entry: GitRepositoryEntry, path: string) =>
  entry.path ? path.slice(entry.path.length + 1) : path;
export const childFirst = (entries: GitRepositoryEntry[]) => [...entries].sort((a, b) =>
  b.path.split('/').length - a.path.split('/').length || b.path.length - a.path.length);

export function fileOwner(entries: GitRepositoryEntry[], path: string) {
  const entry = childFirst(entries).find(entry =>
    entry.available && (!entry.path || path.startsWith(`${entry.path}/`)));
  if (!entry) throw new Error('client.git.thisFolderIsNotAGitRepository');
  return entry;
}

export function parentRepository(entries: GitRepositoryEntry[], entry: GitRepositoryEntry) {
  return entry.path && !entry.independent ? fileOwner(entries, entry.path) : undefined;
}

/** Child commits implicitly update ancestor gitlinks. Capture the original parent state even when
 * that link is a hidden dirty-only row, so editing it invalidates an already open preview. */
export function parentLinks(entries: GitRepositoryEntry[], states: GitChanges[], files: { path: string }[]) {
  if (entries.length < 2) return [];
  const ordered = childFirst(entries.filter(entry => entry.available));
  const byRoot = new Map(states.map(state => [state.root, state]));
  const links = new Map<string, ParentLink>();
  for (const file of files) {
    let entry = ordered.find(item => !item.path || file.path.startsWith(item.path + '/'));
    while (entry?.path && !entry.independent && !links.has(entry.path)) {
      const parent = parentRepository(entries, entry);
      const state = parent && byRoot.get(parent.root);
      const child = byRoot.get(entry.root);
      if (!state || !parent || !child) throw new Error('client.gitStaging.stalePreview');
      const path = localPath(parent, entry.path);
      const reference = state.files.find(item => item.path === path);
      links.set(entry.path, { path: entry.path, parent: parent.root, head: state.head, branch: state.branch,
        index: reference?.indexGitlink ?? null, child: child.head });
      entry = parent;
    }
  }
  return [...links.values()];
}

export function parentLinkGuard(changes: GitChanges | null, files: { path: string }[]) {
  const links = changes?.workspaces && changes.repositories
    ? parentLinks(changes.repositories, changes.workspaces, files) : [];
  return links.length ? { parentLinks: links } : {};
}

export async function readWorkspaces(client: GitClient, entries: GitRepositoryEntry[]): Promise<GitWorkspaceState[]> {
  // Settle the complete read before releasing the polling gate, including failed requests.
  const available = entries.filter(entry => entry.available);
  const results = await Promise.allSettled(available.map(entry => client.changes(entry.root)));
  return results.map((result, index) => {
    if (result.status === 'rejected') throw result.reason;
    return { entry: available[index], changes: result.value };
  });
}

export function workspaceFiles(states: GitWorkspaceState[]): GitChange[] {
  const attached = new Set(states.filter(state => state.entry.independent).map(state => state.entry.path));
  return states.flatMap(({ entry, changes }) => changes.files
    // A dirty child's files are selected directly; its unchanged parent reference is not a file to commit.
    .filter(file => !file.submodule || file.referenceChanged !== false)
    .filter(file => file.status !== '??' || !attached.has(workspacePath(entry, file.path)))
    .map(file => ({ ...file, path: workspacePath(entry, file.path),
      originalPath: file.originalPath ? workspacePath(entry, file.originalPath) : null })));
}

export function selectedByRepository(states: GitWorkspaceState[], files: { path: string; version: string }[]) {
  const entries = states.map(state => state.entry);
  const groups = new Map<string, { path: string; version: string }[]>();
  for (const file of files) {
    const entry = fileOwner(entries, file.path);
    const selected = { ...file, path: localPath(entry, file.path) };
    const state = states.find(state => state.entry.root === entry.root)!;
    if (!state.changes.files.some(current => current.path === selected.path && current.version === selected.version)) {
      throw new Error('client.git.filesOrBranchesHaveChangedRefreshAndSelectTheFiles');
    }
    groups.set(entry.root, [...groups.get(entry.root) ?? [], selected]);
  }
  return groups;
}
