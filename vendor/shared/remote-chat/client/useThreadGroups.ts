import { useMemo, useState } from 'react';
import { previewThreads, THREAD_GROUP_PREVIEW_COUNT } from '../../chat/threadGroupPreview';
import { orderSidebarThreads, projectThreadGroups } from '../sidebar';
import type { ChatState, Thread } from './types';
import { groupingTree, flattenGroupingTree } from '../../chat/groups/tree';
import type { ProjectEntry } from '../../chat/directory/projects';

function toggleProject(previous: Set<string>, cwd: string) {
  const next = new Set(previous);
  if (next.has(cwd)) next.delete(cwd);
  else next.add(cwd);
  return next;
}

export function useThreadGroups(state: ChatState, hasMore?: (threads: Thread[]) => boolean,
  projects?: ReadonlyMap<string, ProjectEntry>) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const filtering = Boolean(state.search.trim());
  const groups = useMemo(() => flattenGroupingTree(
    groupingTree(projectThreadGroups(state.threads, state.sidebar), state.sidebar.grouping,
      projects, state.sidebar.pinnedProjects),
    filtering ? new Set() : collapsed).map((group) => {
    const showAll = filtering || expanded.has(group.id);
    const isCollapsed = !filtering && collapsed.has(group.id);
    // Custom groups can combine conversations from several project sections.
    const ordered = orderSidebarThreads(group.data, state.sidebar);
    const visibleThreads = showAll ? ordered : previewThreads(ordered, state.selected?.id ?? null);
    const unloadedGroup = !state.projectDirectory && state.directorySync && group.kind === 'group'
      && state.groupCursors?.[group.id.slice(6)] !== null;
    const entry = projects?.get(group.id);
    const canPage = entry && entry.loaded < entry.count && (entry.count > THREAD_GROUP_PREVIEW_COUNT || showAll);
    return { ...group, expanded: showAll, collapsed: isCollapsed,
      chatCount: Math.max(group.data.length, entry?.count ?? 0),
      canToggle: !isCollapsed && !filtering
        && Boolean(group.data.length > THREAD_GROUP_PREVIEW_COUNT || unloadedGroup || canPage || hasMore?.(group.data)),
      data: isCollapsed ? [] : visibleThreads };
  }), [state.threads, state.sidebar, state.selected?.id, state.directorySync, state.groupCursors,
    filtering, expanded, collapsed, hasMore, state.projectDirectory, projects]);
  const toggle = (cwd: string) => setExpanded(previous => toggleProject(previous, cwd));
  const toggleCollapse = (cwd: string) => {
    setCollapsed(previous => toggleProject(previous, cwd));
    setExpanded(previous => {
      const next = new Set(previous);
      next.delete(cwd);
      return next;
    });
  };
  return { groups, toggle, toggleCollapse };
}
