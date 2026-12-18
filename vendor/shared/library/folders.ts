import type { FolderPreferences } from './preferences';
import { mergeTree } from './mergeTree';
import {
  emptyTree, FolderIndex, folderTitle, readTree, rootFolder, type LibraryFolder, type LibraryTree, type TreeItem,
} from './tree';

export type FolderNotice = 'folderChanged' | 'folderStorage' | 'folderLocal' | 'folderExists';

export function isFolderNotice(value: string): value is FolderNotice {
  return value === 'folderChanged' || value === 'folderStorage' || value === 'folderLocal' || value === 'folderExists';
}

export interface FolderOptions {
  scope: string;
  preferences: FolderPreferences;
  newId(): string;
  directory?: { putTree?(tree: LibraryTree): Promise<unknown> };
  /** Only the original mind map predates UUIDs. Folder IDs are always UUIDs. */
  originalId?: string;
}

interface Events {
  changed(): void;
  schedule(): void;
  notify(issue: FolderNotice): void;
  clearNotice(issue: FolderNotice): void;
}

function savedTree(stored: string, originalId?: string) {
  try {
    const value = JSON.parse(stored) as { base: unknown; draft?: unknown; pending?: unknown };
    const base = readTree(value.base, originalId);
    const draft = value.draft ? readTree(value.draft, originalId) : base;
    const pending = value.pending === true ? draft : value.pending ? readTree(value.pending, originalId) : undefined;
    return { base, draft, pending };
  } catch { /* Invalid metadata must never hide the local files. */ }
}

function sameTree(left: LibraryTree, right: LibraryTree) {
  if (left === right) return true;
  if (left.revision !== right.revision || left.folders.length !== right.folders.length ||
      left.placements.length !== right.placements.length) return false;
  return left.folders.every(({ id, parentId, title }, i) => right.folders[i].id === id &&
    right.folders[i].parentId === parentId && right.folders[i].title === title) &&
    left.placements.every(({ id, parentId }, i) =>
      right.placements[i].id === id && right.placements[i].parentId === parentId);
}

/** Only the last acknowledged hierarchy and local changes are synchronized. Expansion is device-local. */
export class LibraryFolders {
  private base = emptyTree();
  private stored?: string;
  private pending?: LibraryTree;
  private supported?: boolean;
  index = new FolderIndex(this.base);
  expanded: Set<string>;

  constructor(private readonly options: FolderOptions, private readonly events: Events) {
    this.expanded = options.preferences.expanded(options.scope);
    this.restore();
  }

  private restore() {
    const { preferences, scope } = this.options;
    const stored = preferences.tree(scope);
    if (!stored || stored === this.stored) return false;
    const saved = savedTree(stored, this.options.originalId);
    if (!saved || saved.base.revision < this.base.revision) return false;
    this.stored = stored;
    this.base = saved.base;
    this.pending = saved.pending;
    this.index = new FolderIndex(saved.draft);
    return true;
  }

  get dirty() { return this.base !== this.index.tree; }

  changedElsewhere() { this.events.notify('folderChanged'); }

  refreshLocal() {
    this.restore();
    this.expanded = this.options.preferences.expanded(this.options.scope);
    this.events.changed();
  }

  private persist() {
    const { preferences, scope } = this.options;
    const draft = this.index.tree === this.base ? undefined : this.index.tree;
    const pending = this.pending && this.pending === draft ? true : this.pending;
    this.stored = JSON.stringify({ base: this.base, draft, pending });
    if (!preferences.saveTree(scope, this.stored)) this.events.notify('folderStorage');
  }

  setExpanded(ids: Iterable<string>) {
    const { preferences, scope } = this.options;
    this.expanded = new Set(ids);
    if (!preferences.saveExpanded(scope, this.expanded)) this.events.notify('folderStorage');
    this.events.changed();
  }

  private apply(tree: LibraryTree, reveal = rootFolder) {
    // A second window can save between rendering the tree and receiving its storage event.
    const base = this.index.tree;
    if (this.restore()) {
      const merged = mergeTree({ base, local: tree, remote: this.index.tree });
      tree = merged.tree;
      this.expanded = this.options.preferences.expanded(this.options.scope);
      if (merged.conflict) this.events.notify('folderChanged');
    }
    this.index = new FolderIndex(tree);
    if (!this.options.directory) this.base = tree;
    this.persist();
    const expanded = [...this.expanded].filter(id => this.index.folders.has(id));
    if (reveal || expanded.length !== this.expanded.size) {
      this.setExpanded([...expanded, ...this.index.ancestors(reveal)]);
    } else this.events.changed();
    if (this.supported === false && this.options.directory) this.events.notify('folderLocal');
    this.events.schedule();
  }

  create(name: string, parentId = rootFolder) {
    const title = folderTitle(name);
    if (!title || (parentId && !this.index.folders.has(parentId)) || this.index.duplicate(parentId, title)) return;
    const folder = { id: this.options.newId(), parentId, title };
    this.apply({ ...this.index.tree, folders: [...this.index.tree.folders, folder] }, folder.id);
    return folder.id;
  }

  rename(id: string, name: string) {
    const folder = this.index.folders.get(id);
    const title = folderTitle(name);
    if (!folder || !title || this.index.duplicate(folder.parentId, title, id)) return false;
    this.update({ ...folder, title });
    return true;
  }

  private update(folder: LibraryFolder, reveal?: string) {
    const { tree } = this.index;
    const folders = tree.folders.map(row => row.id === folder.id ? folder : row);
    this.apply({ ...tree, folders }, reveal);
  }

  place(ids: string[], parentId: string) {
    if (!ids.length || (parentId && !this.index.folders.has(parentId))) return;
    this.apply(this.index.place(ids, parentId), parentId);
  }

  move(item: TreeItem, parentId: string) {
    if (!this.index.canMove(item, parentId)) return false;
    if (item.kind !== 'folder') this.place([item.id], parentId);
    else this.update({ ...this.index.folders.get(item.id)!, parentId }, parentId);
    return true;
  }

  remove(ids: Set<string>) {
    this.apply(this.index.removeBranch(ids));
  }

  private adopt(remote: LibraryTree, base = this.base) {
    if (remote.revision < this.base.revision) return;
    // A refresh after an interrupted response can acknowledge an earlier write. Rebase later edits on it.
    if (this.pending && sameTree({ ...this.pending, revision: remote.revision }, remote)) base = this.pending;
    this.pending = undefined;
    const local = this.index.tree;
    const merged = local === base ? { tree: remote, conflict: false } : mergeTree({ base, local, remote });
    this.base = remote;
    this.index = new FolderIndex(sameTree(merged.tree, remote) ? remote : merged.tree);
    this.persist();
    if (merged.conflict) this.events.notify('folderChanged');
    const expanded = [...this.expanded].filter(id => this.index.folders.has(id));
    if (expanded.length !== this.expanded.size) this.setExpanded(expanded);
    else this.events.changed();
  }

  async sync(listing: unknown, current: () => boolean) {
    const { directory } = this.options;
    if (!directory?.putTree || !listing || typeof listing !== 'object' || !('tree' in listing)) {
      if (this.supported !== false && this.dirty) this.events.notify('folderLocal');
      this.supported = false;
      return;
    }
    const remote = readTree(listing.tree, this.options.originalId);
    if (this.supported === false) this.events.clearNotice('folderLocal');
    this.supported = true;
    if (this.restore()) this.events.changed();
    if (remote.revision > this.base.revision) this.adopt(remote);
    const sent = this.index.tree;
    if (this.base === sent || remote.revision < this.base.revision) return;
    if (this.pending !== sent) {
      this.pending = sent;
      this.persist();
    }
    const reply = await directory.putTree(sent);
    if (!current()) return;
    if (this.restore()) this.events.changed();
    if (!reply || typeof reply !== 'object' || !('tree' in reply) ||
        !('conflict' in reply) || typeof reply.conflict !== 'boolean') throw new Error('invalid-library-tree');
    const next = readTree(reply.tree, this.options.originalId);
    if (next.revision < sent.revision || (!reply.conflict && !sameTree({ ...sent, revision: next.revision }, next))) {
      throw new Error('invalid-library-tree');
    }
    // Include edits made while the previous snapshot was in flight, even if the response was a retry.
    this.adopt(next, reply.conflict ? this.base : sent);
    if (this.index.tree !== this.base) this.events.schedule();
  }
}
