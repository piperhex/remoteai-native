import { useMemo, useState } from 'react';
import { displayText as t } from '../localization/messages';
import type { NoteLibrary } from './library';
import { rootFolder, type TreeItem } from './tree';
import { folderOrder, treeRows, type NoteItem, type TreeRow } from './treeRows';
import { useFolderDialog } from './useFolderDialog';

export function useNoteTree(library: NoteLibrary, notes: NoteItem[], active: boolean, locale: string) {
  const [search, query] = useState('');
  const [temporary, setTemporary] = useState<Set<string>>();
  const { folders } = library;
  const { index } = folders;
  const order = useMemo(() => folderOrder(index, locale), [index, locale]);
  const setSearch = (value: string) => { query(value); setTemporary(undefined); };
  const clear = () => setSearch('');
  const dialogs = useFolderDialog(library, active, order, clear);
  const text = search.trim().toLowerCase();
  const matches = text ? new Set(library.entries(text).map(item => item.id)) : undefined;
  // Searching reveals matching paths without changing the user's saved expansion choices.
  const expanded = text ? temporary ?? new Set(index.folders.keys()) : folders.expanded;
  const update = (ids: Set<string>) => text ? setTemporary(ids) : folders.setExpanded(ids);
  const toggle = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    update(next);
  };
  const entries = treeRows({ index, order, notes, expanded, search: text, matches });
  const createIn = (id: string) => { clear(); library.createIn(id); };
  const select = (item: TreeRow) => {
    if (item.kind === 'folder') toggle(item.id);
    else void library.open(item.id);
  };
  return {
    ...dialogs, entries, search, setSearch, clear, createIn, create: () => createIn(rootFolder), select,
    canExpand: order.some(item => !expanded.has(item.id)),
    canCollapse: expanded.size > 0 && order.length > 0,
    expand: () => update(new Set(index.folders.keys())), collapse: () => update(new Set()),
    canMove: (item: TreeItem, to: string) => index.canMove(item, to),
    movable: (item: TreeItem) => item.kind === 'note' ? order.length > 0
      : !!index.parent(item) || (index.children.get(rootFolder)?.length ?? 0) > 1,
    move: (item: TreeItem, to: string) => library.move(item, to),
    moveLabel: (item: TreeRow) => t('client.notes.moveItem', { title: item.title }),
  };
}
