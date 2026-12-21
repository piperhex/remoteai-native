import { useEffect, useState } from 'react';
import type { LibraryAction, LibraryDialogModel, LibraryTreeView } from '../library/actions';
import { rootFolder } from '../library/tree';
import type { TreeRow } from '../library/treeRows';
import { displayText as t } from '../localization/messages';
import type { WorkbookLibrary } from './library';
import { isRecent, recentFolder } from './recent';

export function useRecentTree(library: WorkbookLibrary, base: LibraryTreeView, date: Intl.DateTimeFormat,
  active: boolean) {
  const [collapsed, setCollapsed] = useState(false);
  const [searchClosed, setSearchClosed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const title = t('client.workbooks.recent');
  const rows = library.recents?.rows ?? [];
  const search = base.search.trim().toLowerCase();
  const expanded = search ? !searchClosed : !collapsed;
  const setClosed = search ? setSearchClosed : setCollapsed;
  const matches = rows.filter(row => title.toLowerCase().includes(search)
    || (row.name + '.xlsx').toLowerCase().includes(search));
  const shown = matches.length > 0;
  useEffect(() => { if (!active || !rows.length) setConfirm(false); }, [active, rows.length]);
  useEffect(() => { if (!rows.length) setCollapsed(false); }, [rows.length]);

  const entries: TreeRow[] = [];
  if (shown) entries.push({ kind: 'folder', id: recentFolder, parentId: rootFolder, virtual: true,
    title, depth: 0, count: matches.length, expanded });
  if (expanded) for (const row of matches) {
    entries.push({ id: row.id, kind: 'file', title: row.name + '.xlsx', depth: 1, virtual: true,
      parentId: recentFolder, date: date.format(row.updated), selected: library.current?.id === row.id,
      local: true, status: t('client.workbooks.lastPreview') });
  }
  const tree: LibraryTreeView = {
    ...base, entries: [...entries, ...base.entries], hasFiles: !!rows.length || base.hasFiles,
    setSearch(value) { base.setSearch(value); setSearchClosed(false); },
    canExpand: base.canExpand || (shown && !expanded),
    canCollapse: base.canCollapse || (shown && expanded),
    expand() { base.expand(); if (shown) setClosed(false); },
    collapse() { base.collapse(); if (shown) setClosed(true); },
    select(item) {
      if (item.id === recentFolder) setClosed(expanded);
      else base.select(item);
    },
    movable: item => !isRecent(item.id) && base.movable(item),
    canMove: (item, to) => !isRecent(item.id) && !isRecent(to) && base.canMove(item, to),
    move: (item, to) => !isRecent(item.id) && !isRecent(to) && base.move(item, to),
  };

  const clear = t('client.workbooks.clearRecent');
  const actions = (id: string): LibraryAction[] => [{
    key: 'clear', label: id === recentFolder ? clear : t('client.workbooks.removeRecent'),
    run: () => id === recentFolder ? setConfirm(true) : void library.removeRecent(id),
  }];
  const dialog: LibraryDialogModel | undefined = confirm ? {
    title: '', heading: clear, label: clear, value: '', submit: clear, deleting: true, disabled: library.locked,
    message: t('client.workbooks.confirmClearRecent'), change() {}, cancel: () => setConfirm(false),
    confirm() { setConfirm(false); void library.removeRecent(); },
  } : undefined;
  return { tree, actions, dialog };
}
