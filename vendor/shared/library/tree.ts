import { cleanTitle, uuid } from '../replicas/model';

export const rootFolder = '';
export interface Placement { id: string; parentId: string }
export interface LibraryFolder extends Placement { title: string }
export interface LibraryTree { revision: number; folders: LibraryFolder[]; placements: Placement[] }
export type TreeItem = { kind: 'folder' | 'file' | 'note'; id: string };
export const emptyTree = (): LibraryTree => ({ revision: 0, folders: [], placements: [] });
export const folderTitle = (name: string) => cleanTitle(name).trim();

const nilId = '00000000-0000-0000-0000-000000000000';
const invalid = () => new Error('invalid-library-tree');
const validId = (id: unknown): id is string => typeof id === 'string' && id !== nilId && uuid.test(id);

function readPlacement(item: unknown, originalId?: string): Placement {
  if (!item || typeof item !== 'object' || !('id' in item) || !('parentId' in item)) throw invalid();
  const { id, parentId } = item;
  if (!validId(id) && !(originalId && id === originalId)) throw invalid();
  if (parentId !== rootFolder && !validId(parentId)) throw invalid();
  return { id, parentId };
}

function readFolder(item: unknown): LibraryFolder {
  if (!item || typeof item !== 'object' || !('title' in item)) throw invalid();
  const { title } = item;
  if (!title || typeof title !== 'string' || title !== folderTitle(title)) throw invalid();
  return { ...readPlacement(item), title };
}

function groupByParent<T extends Placement>(items: T[]) {
  const children = new Map<string, T[]>();
  for (const item of items) {
    const group = children.get(item.parentId) ?? [];
    group.push(item);
    children.set(item.parentId, group);
  }
  return children;
}

/** Validate and project only structural metadata. Never echo view state or other fields to the directory. */
export function readTree(raw: unknown, originalId?: string): LibraryTree {
  if (!raw || typeof raw !== 'object') throw invalid();
  const { revision, folders, placements } = raw as LibraryTree;
  if (!Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(folders) || !Array.isArray(placements)) {
    throw invalid();
  }
  const tree = { revision, folders: folders.map(readFolder),
    placements: placements.map(item => readPlacement(item, originalId)) };
  const ids = new Set(tree.folders.map(folder => folder.id));
  if (ids.size !== tree.folders.length) throw invalid();
  const index = new FolderIndex(tree);
  if (index.branch(rootFolder).size !== tree.folders.length + 1) throw invalid();
  for (const siblings of index.children.values()) {
    if (new Set(siblings.map(folder => folder.title.toLowerCase())).size !== siblings.length) throw invalid();
  }
  for (const { id, parentId } of tree.placements) {
    if (!index.folders.has(parentId) || ids.has(id)) throw invalid();
    ids.add(id);
  }
  return tree;
}

export class FolderIndex {
  readonly folders: Map<string, LibraryFolder>;
  readonly children: Map<string, LibraryFolder[]>;
  readonly parents: Map<string, string>;

  constructor(readonly tree: LibraryTree) {
    this.folders = new Map(tree.folders.map(folder => [folder.id, folder]));
    this.children = groupByParent(tree.folders);
    this.parents = new Map(tree.placements.map(item => [item.id, item.parentId]));
  }

  parent({ id, kind }: TreeItem) {
    return (kind === 'folder' ? this.folders.get(id)?.parentId : this.parents.get(id)) ?? rootFolder;
  }

  branch(id: string) {
    const ids = new Set([id]);
    for (const parent of ids) {
      for (const child of this.children.get(parent) ?? []) ids.add(child.id);
    }
    return ids;
  }

  ancestors(id: string) {
    const result = new Set<string>();
    let folder = this.folders.get(id);
    while (folder && !result.has(folder.id)) {
      result.add(folder.id);
      folder = this.folders.get(folder.parentId);
    }
    return result;
  }

  duplicate(parentId: string, title: string, except?: string) {
    const name = folderTitle(title).toLowerCase();
    return this.children.get(parentId)?.some(row => row.id !== except && row.title.toLowerCase() === name) ?? false;
  }

  canMove(item: TreeItem, to: string) {
    if (this.parent(item) === to || (to && !this.folders.has(to))) return false;
    if (item.kind !== 'folder') return true;
    const folder = this.folders.get(item.id);
    return !!folder && !this.ancestors(to).has(item.id) && !this.duplicate(to, folder.title);
  }

  place(ids: string[], parentId: string) {
    const moving = new Set(ids);
    const placements = this.tree.placements.filter(row => !moving.has(row.id));
    if (parentId) placements.push(...ids.map(id => ({ id, parentId })));
    return { ...this.tree, placements };
  }

  removeBranch(ids: Set<string>) {
    const folders = this.tree.folders.filter(row => !ids.has(row.id));
    const placements = this.tree.placements.filter(row => !ids.has(row.parentId));
    return { ...this.tree, folders, placements };
  }
}
