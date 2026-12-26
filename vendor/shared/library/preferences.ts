export type LibraryKind = 'notes' | 'boards' | 'workbooks' | 'mind-map' | 'presentations';

export interface PreferenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

// Keep edits in memory if local storage is unavailable. A later write can make them durable again.
export function safeStorage(storage?: PreferenceStorage) {
  const unsaved = new Map<string, string | null>();
  function read(key: string) {
    if (unsaved.has(key)) return unsaved.get(key);
    try { return storage?.getItem(key) ?? null; }
    catch { return null; }
  }
  function write(key: string, value: string | null) {
    if (!storage) { unsaved.set(key, value); return true; }
    try {
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
      unsaved.delete(key);
      return true;
    } catch { unsaved.set(key, value); return false; }
  }
  return { read, write };
}

// Preserve the original note keys, including the signed-out library.
const treeKey = (kind: LibraryKind, scope: string) => 'remoteai:' + kind + ':tree:v1:' + scope;
const expandedKey = (kind: LibraryKind, scope: string) => 'remoteai:' + kind + ':expanded:' + scope;
export const isFolderPreference = (kind: LibraryKind, scope: string, key: string | null) =>
  key === treeKey(kind, scope) || key === expandedKey(kind, scope);

export function folderPreferences(kind: LibraryKind, storage?: PreferenceStorage) {
  const { read, write } = safeStorage(storage);
  return {
    tree: (scope: string) => read(treeKey(kind, scope)),
    saveTree: (scope: string, value: string) => write(treeKey(kind, scope), value),
    expanded(scope: string): Set<string> {
      try {
        const items: unknown = JSON.parse(read(expandedKey(kind, scope)) ?? '[]');
        if (Array.isArray(items)) return new Set(items.filter(id => typeof id === 'string'));
      } catch { /* A damaged view preference must not prevent access to the library. */ }
      return new Set();
    },
    saveExpanded: (scope: string, ids: Set<string>) => write(expandedKey(kind, scope), JSON.stringify([...ids])),
  };
}

export type FolderPreferences = ReturnType<typeof folderPreferences>;
