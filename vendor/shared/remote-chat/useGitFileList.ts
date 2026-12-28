import { useMemo, useState } from 'react';
import { compactDirectory, fileArea, fileTree, GIT_AREAS, type GitArea, type GitFileNode } from './gitFiles';
import type { GitChange, GitRepositoryEntry } from './gitTypes';

export interface GitFileRow {
  id: string; name: string; path: string; depth: number; kind: 'area' | 'folder' | 'file';
  area: GitArea; files: GitChange[]; file?: GitChange; collapsed?: boolean; repository?: GitRepositoryEntry;
}

type Mode = 'tree' | 'flat';
type Grouping = 'status' | 'commit';
interface Group { id: string; area: GitArea; files: GitChange[]; tree: GitFileNode[] }
const areas = new Map(GIT_AREAS.map(area => [area.id, area]));
const status = (file: GitChange) => areas.get(fileArea(file))!;

function treeRows(nodes: GitFileNode[], options: {
  group: Group; collapsed: Set<string>; depth: number; compact: boolean;
}): GitFileRow[] {
  return nodes.flatMap(item => {
    const node = options.compact ? compactDirectory(item) : item;
    const id = `${options.group.id}:${node.path}`;
    const collapsed = options.collapsed.has(id);
    const row: GitFileRow = { id, name: node.name, path: node.path, depth: options.depth,
      kind: node.children.length || node.repository || !node.file ? 'folder' : 'file',
      area: node.file ? status(node.file) : options.group.area, files: node.files, file: node.file,
      collapsed, repository: node.repository };
    if (collapsed || !node.children.length) return [row];
    return [row, ...treeRows(node.children, { ...options, depth: options.depth + 1 })];
  });
}

function fileGroups(files: GitChange[], repositories: GitRepositoryEntry[] | undefined, grouping: Grouping) {
  const grouped = new Map<string, GitChange[]>();
  for (const file of files) {
    const id = fileArea(file);
    const key = grouping === 'commit' && id !== 'conflict' && id !== 'untracked' ? 'changes' : id;
    const group = grouped.get(key);
    if (group) group.push(file);
    else grouped.set(key, [file]);
  }
  const sections = grouping === 'commit' ? ['conflict', 'changes', 'untracked'] as const
    : GIT_AREAS.map(area => area.id);
  return sections.flatMap(id => {
    const files = grouped.get(id);
    if (!files) return [];
    const area = areas.get(id === 'changes' ? 'unstaged' : id)!;
    return [{ id, area, files, tree: fileTree(files, repositories) }];
  });
}

function groupRows(group: Group, options: { collapsed: Set<string>; mode: Mode; compact: boolean }): GitFileRow[] {
  const { id, area, files, tree } = group;
  const { collapsed, mode, compact } = options;
  const name = id === 'changes' ? 'client.git.changes' : area.label;
  const heading: GitFileRow = { id, name, path: name, depth: 0, kind: 'area', area, files,
    collapsed: collapsed.has(id) };
  if (heading.collapsed) return [heading];
  const depth = compact ? 1 : 0;
  const children: GitFileRow[] = mode === 'tree' ? treeRows(tree, { group, collapsed, depth, compact })
    : [...files].sort((a, b) => a.path.localeCompare(b.path)).map(file => ({
      id: `${id}:${file.path}`, name: file.path.split('/').pop()!, path: file.path,
      depth, kind: 'file', area: status(file), files: [file], file }));
  return [heading, ...children];
}

export function useGitFileList(files: GitChange[], repositories?: GitRepositoryEntry[], grouping: Grouping = 'status') {
  const [mode, setMode] = useState<Mode>('tree');
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const compact = grouping === 'commit';
  const unified = !compact && Boolean(repositories?.length);
  const groups = useMemo(() => unified
    ? [{ id: 'unstaged', area: areas.get('unstaged')!, tree: fileTree(files, repositories), files }]
    : fileGroups(files, repositories, grouping), [files, repositories, grouping, unified]);
  const rows = useMemo(() => unified
    ? treeRows(groups[0].tree, { group: groups[0], collapsed, depth: 0, compact })
    : groups.flatMap(group => groupRows(group, { collapsed, mode, compact })),
  [groups, mode, collapsed, unified, compact]);
  const toggleFolder = (id: string) => setCollapsed(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const collapseAll = () => {
    const all = groups.flatMap(group => groupRows(group, { collapsed: new Set(), mode: 'tree', compact }));
    setCollapsed(new Set(all.filter(row => row.kind !== 'file').map(row => row.id)));
  };
  const expandAll = () => setCollapsed(new Set());
  return { mode, setMode, rows, toggleFolder, collapseAll, expandAll, compact };
}
