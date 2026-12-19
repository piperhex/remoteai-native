import { EMPTY_GROUPING, projectAssignments, type Grouping } from './model';
import { projectKey, projectPath, sectionId, type ProjectEntry } from '../directory/projects';
import { projectDisplayPath, projectIdentity } from '../projectPaths';

export interface ProjectSection<T> { id?: string; cwd: string; label: string; data: T[]; pinned?: boolean }
export interface GroupSection<T> extends ProjectSection<T> {
  id: string; kind: 'group' | 'project'; icon?: string; depth: number;
}
interface Node<T> { section: GroupSection<T>; children: Node<T>[] }

function projectSections<T>(input: ProjectSection<T>[], grouping: Grouping,
  directory: ReadonlyMap<string, ProjectEntry> | undefined, pinnedProjects: string[]) {
  const sections = input.map(section => ({ ...section, id: sectionId(section.id ?? projectKey(section.cwd)) }));
  const present = new Set(sections.map(section => section.id));
  for (const [key, entry] of directory ?? []) {
    if (!key.startsWith('project:') || present.has(key)) continue;
    const cwd = projectPath(entry.key);
    sections.push({ id: key, cwd, label: entry.label || cwd.split(/[\\/]/).filter(Boolean).at(-1) || cwd, data: [] });
    present.add(key);
  }
  for (const path of Object.keys(grouping.projects)) {
    const cwd = projectDisplayPath(path);
    const id = sectionId(projectKey(cwd));
    if (cwd && !present.has(id)) {
      sections.push({ id, cwd, label: cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? cwd, data: [] });
      present.add(id);
    }
  }
  if (directory?.size) {
    const pins = new Set(pinnedProjects.map(cwd => sectionId(projectKey(cwd))));
    const priority = (item: typeof sections[number]) => item.pinned ? 2 : Number(pins.has(item.id));
    const activity = (item: { id: string }) => directory.get(item.id)?.updatedAt ?? 0;
    sections.sort((a, b) => priority(b) - priority(a) || activity(b) - activity(a)
      || a.id.localeCompare(b.id));
  }
  return sections;
}

/** Custom groups own projects and explicit conversation placements. Each conversation appears once. */
export function groupingTree<T extends { id: string }>(input: ProjectSection<T>[], grouping = EMPTY_GROUPING,
  directory?: ReadonlyMap<string, ProjectEntry>, pinnedProjects: string[] = []) {
  const sections = projectSections(input, grouping, directory, pinnedProjects);
  const assignments = projectAssignments(grouping);
  const roots: Node<T>[] = [];
  const nodes = new Map(grouping.groups.map(group => [group.id, { section: {
    id: `group:${group.id}`, kind: 'group' as const, cwd: '', label: group.name,
    icon: group.icon, depth: 0, data: [] as T[],
  }, children: [] as Node<T>[] }]));
  const destination = (id: string | null | undefined) => id ? nodes.get(id) : undefined;
  for (const group of grouping.groups) {
    const node = nodes.get(group.id)!;
    (destination(group.parentId)?.children ?? roots).push(node);
  }
  const loose: T[] = [];
  for (const section of sections) {
    const data = section.data.filter(thread => {
      if (!Object.hasOwn(grouping.threads, thread.id)) return true;
      const target = destination(grouping.threads[thread.id]);
      (target?.section.data ?? loose).push(thread);
      return false;
    });
    // Keep assigned project headings visible even when every conversation was moved separately.
    const id = section.id;
    const project = projectIdentity(section.cwd);
    const heading = directory?.get(id);
    if (!data.length && !heading && !assignments.has(project)) continue;
    const node: Node<T> = { section: { ...section, data, kind: 'project', label: heading?.label || section.label,
      id, depth: 0 }, children: [] };
    (destination(assignments.get(project))?.children ?? roots).push(node);
  }
  if (loose.length || directory?.has('ungrouped')) {
    roots.push({ section: { id: 'ungrouped', kind: 'project', cwd: '', label: '',
      data: loose, depth: 0 }, children: [] });
  }
  return roots;
}

export function flattenGroupingTree<T>(nodes: Node<T>[], collapsed: ReadonlySet<string>, depth = 0): GroupSection<T>[] {
  return nodes.flatMap(node => [{ ...node.section, depth },
    ...(collapsed.has(node.section.id) ? [] : flattenGroupingTree(node.children, collapsed, depth + 1))]);
}
