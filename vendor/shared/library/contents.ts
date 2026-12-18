import { rootFolder, type FolderIndex } from './tree';

export function folderContents<T extends { id: string }>(index: FolderIndex, id: string, entries: T[]) {
  const folder = index.folders.get(id);
  if (!folder) return;
  const ids = index.branch(id);
  const files = new Map<string, T>();
  for (const row of entries) {
    if (ids.has(index.parents.get(row.id) ?? rootFolder)) files.set(row.id, row);
  }
  return { folder, ids, files, index };
}

export type FolderContents<T extends { id: string }> = NonNullable<ReturnType<typeof folderContents<T>>>;

// A new placement can arrive from another tab before that file appears in the local list.
function changedPlacements<T extends { id: string }>(before: FolderContents<T>, after: FolderContents<T>) {
  for (const [id, parent] of after.index.parents) {
    if (after.ids.has(parent) && before.index.parents.get(id) !== parent) return true;
  }
  return false;
}

/** A confirmation applies only to the exact subtree the user saw before opening the dialog. */
export function unchanged<T extends { id: string }>(before: FolderContents<T>, now: FolderContents<T> | undefined,
  sameFile: (before: T, after: T) => boolean) {
  if (!now || now.ids.size !== before.ids.size || now.files.size !== before.files.size) return false;
  if (changedPlacements(before, now) || changedPlacements(now, before)) return false;
  for (const id of before.ids) {
    const folder = now.index.folders.get(id);
    const old = before.index.folders.get(id)!;
    if (!now.ids.has(id) || folder?.title !== old.title || folder.parentId !== old.parentId) return false;
  }
  for (const [id, row] of before.files) {
    const current = now.files.get(id);
    if (!current || !sameFile(row, current)) return false;
  }
  return true;
}
