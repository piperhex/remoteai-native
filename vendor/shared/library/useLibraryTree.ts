import { useMemo, useState } from 'react';
import { displayText as t } from '../localization/messages';
import type { FolderOwner } from './actions';
import { rootFolder, type TreeItem } from './tree';
import { folderOrder, treeRows, type FileItem, type TreeRow } from './treeRows';
import { useFolderDialog } from './useFolderDialog';

interface TreeOptions {
  active: boolean;
  locale: string;
  create(parentId: string): void;
  open(id: string): void;
  matches?(query: string): string[];
}

export function useLibraryTree(library: FolderOwner, files: FileItem[], options: TreeOptions) {
  const { active, locale } = options;
  const [search, query] = useState('');
  const [temporary, setTemporary] = useState<Set<string>>();
  const { folders } = library;
  const { index } = folders;
  const order = useMemo(() => folderOrder(index, locale), [index, locale]);
  const setSearch = (value: string) => { query(value); setTemporary(undefined); };
  const clear = () => setSearch('');
  const dialogs = useFolderDialog(library, active, order, clear);
  const text = search.trim().toLowerCase();
  const matches = text ? new Set(options.matches?.(text) ??
    files.filter(row => row.title.toLowerCase().includes(text)).map(row => row.id)) : undefined;
  // Searching reveals matching paths without changing the user's saved expansion choices.
  const expanded = text ? temporary ?? new Set(index.folders.keys()) : folders.expanded;
  const update = (ids: Set<string>) => text ? setTemporary(ids) : folders.setExpanded(ids);
  const toggle = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    update(next);
  };
  const entries = treeRows({ index, order, files, expanded, search: text, matches });
  const createIn = (id: string) => { clear(); options.create(id); };
  const select = (item: TreeRow) => {
    if (item.kind === 'folder') toggle(item.id);
    else options.open(item.id);
  };
  return {
    ...dialogs, library, entries, search, setSearch, clear, createIn, select,
    create: () => createIn(rootFolder), hasFiles: files.length > 0,
    canExpand: order.some(item => !expanded.has(item.id)),
    canCollapse: expanded.size > 0 && order.length > 0,
    expand: () => update(new Set(index.folders.keys())), collapse: () => update(new Set()),
    canMove: (item: TreeItem, to: string) => index.canMove(item, to),
    movable: (item: TreeItem) => item.kind !== 'folder' ? order.length > 0
      : !!index.parent(item) || (index.children.get(rootFolder)?.length ?? 0) > 1,
    move: (item: TreeItem, to: string) => library.move(item, to),
    moveLabel: (item: TreeRow) => t('client.notes.moveItem', { title: item.title }),
  };
}
