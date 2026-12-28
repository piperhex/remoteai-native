import type { GitChange, GitRepositoryEntry } from './gitTypes';

export const GIT_AREAS = [
  { id: 'conflict', label: "client.git.conflict", color: '#bf3945', background: '#fff0f1' },
  { id: 'unstaged', label: "client.git.unstaged", color: '#2868b2', background: '#edf4ff' },
  { id: 'staged', label: "client.git.staged", color: '#14785b', background: '#eaf7f0' },
  { id: 'mixed', label: "client.git.partiallyStaged", color: '#8256b5', background: '#f5efff' },
  { id: 'untracked', label: "client.git.untracked", color: '#9a6312', background: '#fff7e7' },
] as const;
export type GitArea = typeof GIT_AREAS[number];
export function fileArea(file: GitChange): GitArea['id'] {
  if (file.conflict) return 'conflict';
  if (file.status === '??') return 'untracked';
  if (file.status[0] === ' ') return 'unstaged';
  return file.status[1] === ' ' ? 'staged' : 'mixed';
}
export interface GitFileNode<T = GitChange> {
  path: string; name: string; files: T[]; children: GitFileNode<T>[]; file?: T;
  repository?: GitRepositoryEntry;
}
export function fileTree<T extends { path: string }>(files: T[], repositories: GitRepositoryEntry[] = []) {
  const root: GitFileNode<T> = { path: '', name: '', files: [], children: [] };
  const nodes = new Map<string, GitFileNode<T>>();
  const repositoryByPath = new Map(repositories.map(entry => [entry.path, entry]));
  for (const file of files) {
    let parent = root;
    const parts = file.path.split('/');
    parts.forEach((name, index) => {
      const path = parent.path ? `${parent.path}/${name}` : name;
      let node = nodes.get(path);
      if (!node) {
        node = { path, name, files: [], children: [], repository: repositoryByPath.get(path),
          file: index === parts.length - 1 ? file : undefined };
        parent.children.push(node);
        nodes.set(path, node);
      }
      if (index === parts.length - 1) node.file = file;
      node.files.push(file); parent = node;
    });
  }
  const sort = (nodes: GitFileNode<T>[]): GitFileNode<T>[] => nodes.sort((a, b) =>
    Number(!!a.file && !a.repository && !a.children.length) - Number(!!b.file && !b.repository && !b.children.length) || a.name.localeCompare(b.name)).map(node =>
    ({ ...node, children: sort(node.children) }));
  return sort(root.children);
}
// Only compact chains of ordinary directories. A repository can have its own selectable Git link.
export function compactDirectory<T>(node: GitFileNode<T>) {
  const names = [node.name];
  while (!node.file && !node.repository && node.children.length === 1) {
    const child = node.children[0];
    if (child.file || child.repository) break;
    names.push(child.name);
    node = child;
  }
  return names.length === 1 ? node : { ...node, name: names.join('/') };
}
export function selectionState(files: GitChange[], selected: Record<string, string>): boolean | 'mixed' {
  const selectable = files.filter(file => !file.conflict);
  const count = selectable.filter(file => selected[file.path] === file.version).length;
  if (!count) return false;
  return count === selectable.length ? true : 'mixed';
}
export function toggleFiles(previous: Record<string, string>, files: GitChange[]) {
  const next = { ...previous };
  const remove = selectionState(files, previous) === true;
  for (const file of files.filter(file => !file.conflict)) {
    if (remove) delete next[file.path]; else next[file.path] = file.version;
  }
  return next;
}
