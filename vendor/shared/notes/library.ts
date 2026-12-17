import { ReplicaLibrary, type ReplicaNotice } from '../replicas/library';
import { currentCopy, currentNote, noteFormat, type NoteBody, type NoteOptions, type NoteRecord } from './model';
import type { NoteDocument, NoteFileIssue } from './markdownFiles';
import { NoteFolders, type FolderNotice } from './folders';
import { rootFolder, type TreeItem } from './tree';

type FileNotice = 'copied' | 'copyFailed' | 'exported' | 'downloadsFull' | 'renameFailed'
  | NoteFileIssue | FolderNotice;
export type NoteNotice = ReplicaNotice | FileNotice;

// Publishing a draft can acknowledge the same content under a new revision while a dialog is open.
export function sameTarget(target: NoteRecord, latest?: NoteRecord) {
  if (!latest) return false;
  const before = currentNote(target)!;
  const after = currentNote(latest)!;
  if (before === after) return true;
  if (noteFormat.title(before.title) !== noteFormat.title(after.title)) return false;
  if ('versionKey' in before) return 'versionKey' in after && before.revision === after.revision;
  const copy = currentCopy(latest);
  return before.salt === copy?.salt && copy.revision === after.revision;
}

export type FolderContents = NonNullable<ReturnType<NoteLibrary['contents']>>;

export class NoteLibrary extends ReplicaLibrary<NoteBody, NoteOptions, FileNotice> {
  readonly folders: NoteFolders;

  constructor(options: NoteOptions) {
    const { peers, preferences, scope } = options;
    super(options, noteFormat, source => peers.bindNoteSource(source), {
      read: () => preferences.openNote(scope),
      save: id => preferences.saveOpenNote(scope, id),
    });
    this.folders = new NoteFolders(options, {
      changed: () => this.emit(), schedule: () => this.schedule(), notify: issue => this.notify(issue),
    });
  }

  protected syncMetadata(listing: unknown, current: () => boolean) {
    return this.folders.sync(listing, current);
  }

  createIn(parentId: string, documents?: NoteDocument[]) {
    if (parentId && !this.folders.index.folders.has(parentId)) return this.notify('folderChanged');
    const ids = this.create(documents);
    if (parentId) this.folders.place(ids, parentId);
  }

  move(item: TreeItem, destination: string) {
    if (item.kind === 'note' && !this.record(item.id)) return false;
    return this.folders.move(item, destination);
  }

  remove(id = this.active) {
    if (id && this.removeBatch([id]) && this.folders.index.parents.has(id)) this.folders.place([id], rootFolder);
  }

  contents(id: string) {
    const { index } = this.folders;
    const folder = index.folders.get(id);
    if (!folder) return;
    const ids = index.branch(id);
    const notes = new Map<string, NoteRecord>();
    for (const row of this.entries()) {
      if (ids.has(index.parents.get(row.id) ?? rootFolder)) notes.set(row.id, row);
    }
    return { folder, ids, notes, index };
  }

  unchanged(before: FolderContents) {
    const now = this.contents(before.folder.id);
    if (!now || now.ids.size !== before.ids.size || now.notes.size !== before.notes.size) return false;
    for (const id of before.ids) {
      const folder = now.index.folders.get(id);
      const old = before.index.folders.get(id)!;
      if (!now.ids.has(id) || folder?.title !== old.title || folder.parentId !== old.parentId) return false;
    }
    for (const [id, row] of before.notes) {
      if (!sameTarget(row, now.notes.get(id))) return false;
      if (now.index.parents.get(id) !== before.index.parents.get(id)) return false;
    }
    return true;
  }

  removeFolder(contents: FolderContents) {
    if (!this.unchanged(contents)) return this.notify('folderChanged');
    if (this.removeBatch([...contents.notes.keys()])) this.folders.remove(contents.ids);
  }

  edit({ title, markdown }: { title?: string; markdown?: string }) {
    this.update(title, markdown === undefined ? undefined : { markdown });
  }
}
