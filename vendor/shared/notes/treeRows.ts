import { rootFolder, type FolderIndex, type NoteFolder } from './tree';

export interface NoteItem {
  id: string;
  title: string;
  selected: boolean;
  local: boolean;
  status: string;
  date: string;
}

export interface FolderRow extends NoteFolder { kind: 'folder'; depth: number; count: number; expanded: boolean }
export type TreeRow = FolderRow | (NoteItem & { kind: 'note'; depth: number });
export interface FolderChoice { id: string; title: string; depth: number }

export function folderOrder(index: FolderIndex, locale: string) {
  const compare = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }).compare;
  const children = (id: string) => [...index.children.get(id) ?? []].sort((a, b) => compare(b.title, a.title));
  const pending = children(rootFolder).map(folder => ({ ...folder, depth: 0 }));
  const result: (NoteFolder & { depth: number })[] = [];
  while (pending.length) {
    const item = pending.pop()!;
    result.push(item);
    for (const child of children(item.id)) pending.push({ ...child, depth: item.depth + 1 });
  }
  return result;
}

interface RowOptions {
  index: FolderIndex;
  order: ReturnType<typeof folderOrder>;
  notes: NoteItem[];
  expanded: Set<string>;
  search: string;
  matches?: Set<string>;
}

function groupedNotes({ index, order, notes, matches, search }: RowOptions) {
  const include = new Set<string>();
  const groups = new Map<string, NoteItem[]>();
  for (const folder of order) {
    if (include.has(folder.parentId) || folder.title.toLowerCase().includes(search)) include.add(folder.id);
  }
  for (const note of notes) {
    const parent = index.parents.get(note.id) ?? rootFolder;
    if (matches && !matches.has(note.id) && !include.has(parent)) continue;
    const entries = groups.get(parent) ?? [];
    entries.push(note);
    groups.set(parent, entries);
  }
  const counts = new Map(Array.from(groups, ([id, group]) => [id, group.length]));
  for (let i = order.length - 1; i >= 0; i--) {
    const { id, parentId } = order[i];
    if (!include.has(id) && !counts.has(id)) continue;
    include.add(id);
    include.add(parentId);
    counts.set(parentId, (counts.get(parentId) ?? 0) + (counts.get(id) ?? 0));
  }
  return { groups, counts, include };
}

/** Iterative depth-first traversal keeps the same sibling order and search behavior on every client. */
export function treeRows(options: RowOptions) {
  const { order, expanded, matches } = options;
  const { groups, counts, include } = groupedNotes(options);
  const result: TreeRow[] = [];
  const stack: { id: string; depth: number }[] = [{ id: rootFolder, depth: 0 }];
  const appendNotes = () => {
    const { id, depth } = stack.pop()!;
    for (const item of groups.get(id) ?? []) result.push({ ...item, kind: 'note', depth });
  };
  for (const folder of order) {
    const { depth, id, parentId } = folder;
    while (stack.length > depth + 1) appendNotes();
    if (stack.at(-1)?.id !== parentId || (matches && !include.has(id))) continue;
    result.push({ ...folder, kind: 'folder', count: counts.get(id) ?? 0, expanded: expanded.has(id) });
    if (expanded.has(id)) stack.push({ id, depth: depth + 1 });
  }
  while (stack.length) appendNotes();
  return result;
}
