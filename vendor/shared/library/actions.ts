import { displayText as t } from '../localization/messages';
import type { FolderNotice, LibraryFolders } from './folders';
import type { LibraryKind } from './preferences';
import type { TreeItem } from './tree';
import type { FolderChoice, TreeRow } from './treeRows';
import type { useLibraryTree } from './useLibraryTree';

export interface LibraryDialogModel {
  title: string;
  value: string;
  label: string;
  heading: string;
  submit: string;
  deleting?: boolean;
  busy?: boolean;
  disabled: boolean;
  message?: string;
  error?: string;
  choices?: FolderChoice[];
  change(value: string): void;
  confirm(): void;
  cancel(): void;
}

export interface FolderRemoval {
  title: string;
  message?: string;
  remove(): void;
}

export interface FolderOwner {
  readonly signedIn: boolean;
  readonly folders: LibraryFolders;
  move(item: TreeItem, to: string): boolean;
  folderRemoval(id: string): FolderRemoval | undefined;
}

export interface LibraryAction {
  key: 'create' | 'folder' | 'rename' | 'delete' | 'duplicate' | 'import' | 'export' | 'archive'
    | 'clear' | 'reference';
  label: string;
  run(): void;
  disabled?: boolean;
}

export type LibraryTreeView = ReturnType<typeof useLibraryTree>;

export interface TreeView {
  kind: LibraryKind;
  active: boolean;
  busy: boolean;
  loaded: boolean;
  tree: LibraryTreeView;
  dialog?: LibraryDialogModel;
  actions(item: TreeRow): readonly LibraryAction[];
}

export interface LibraryList extends TreeView {
  title: string;
  searchLabel: string;
  noResults: string;
  createLabel: string;
  empty: string;
  select: string;
  hint: string;
  back(): void;
  refresh?: { label: string; busy: boolean; run(): void };
  importFile?: { label: string; hint?: string; run(parentId?: string): void };
  offline?: boolean;
  loadingFailed?: boolean;
  selected?: string;
}

export function folderActions(tree: LibraryTreeView, id: string, options: {
  create: string; importFile?: LibraryList['importFile']; archive?: (parentId: string) => void;
}) {
  const actions: LibraryAction[] = [
    { key: 'create', label: options.create, run: () => tree.createIn(id) },
    { key: 'folder', label: t('client.notes.createFolder'), run: () => tree.askFolder('create', id) },
    { key: 'rename', label: t('client.projectExplorer.rename'), run: () => tree.askFolder('rename', id) },
  ];
  const { importFile, archive } = options;
  if (importFile) actions.push({ key: 'import', label: importFile.label, run: () => importFile.run(id) });
  if (archive) actions.push({ key: 'archive', label: t('client.notes.exportFolder'), run: () => archive(id) });
  actions.push({ key: 'delete', label: t('client.projectExplorer.delete'), run: () => tree.askFolder('delete', id) });
  return actions;
}

export function folderMessage(issue: FolderNotice | 'folderUnavailable') {
  if (issue === 'folderChanged') return t('client.library.folderChanged');
  if (issue === 'folderUnavailable') return t('client.library.folderUnavailable');
  return t('client.notes.' + issue);
}
