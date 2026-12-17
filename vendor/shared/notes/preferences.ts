import { defaultShortcuts, isNoteShortcuts, type NoteShortcuts } from './shortcuts';

const modeKey = 'remoteai:notes:editor-mode';
const splitKey = (mobile: boolean) => 'remoteai:notes:source-' + (mobile ? 'height' : 'width');
const shortcutsKey = 'remoteai:notes:shortcuts';
const openNoteKey = (scope: string) => 'remoteai:notes:open:' + scope;
const treeKey = (scope: string) => 'remoteai:notes:tree:v1:' + scope;
const expandedKey = (scope: string) => 'remoteai:notes:expanded:' + scope;
export const isFolderPreference = (scope: string, key: string | null) =>
  key === treeKey(scope) || key === expandedKey(scope);
type EditorMode = 'wysiwyg' | 'ir' | 'sv';

export function isEditorMode(value: unknown): value is EditorMode {
  return value === 'wysiwyg' || value === 'ir' || value === 'sv';
}

export const minNoteSplit = 0.1;

export function isNoteSplit(value: unknown): value is number {
  return typeof value === 'number' && value >= minNoteSplit && value <= 1 - minNoteSplit;
}

export function notePreferences(storage: {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}) {
  const unsaved = new Map<string, string | null>();
  function read(key: string) {
    if (unsaved.has(key)) return unsaved.get(key);
    try { return storage.getItem(key); }
    catch { return null; }
  }
  function write(key: string, value: string | null) {
    try {
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
      unsaved.delete(key);
      return true;
    } catch { unsaved.set(key, value); return false; }
  }
  return {
    mode(): EditorMode {
      const saved = read(modeKey);
      return isEditorMode(saved) ? saved : 'ir';
    },
    saveMode: (mode: EditorMode) => write(modeKey, mode),
    splitRatio(mobile: boolean) {
      const ratio = Number(read(splitKey(mobile)));
      return isNoteSplit(ratio) ? ratio : 0.5;
    },
    saveSplitRatio(mobile: boolean, ratio: number) {
      if (isNoteSplit(ratio)) write(splitKey(mobile), String(ratio));
    },
    shortcuts(): NoteShortcuts {
      try {
        const saved: unknown = JSON.parse(read(shortcutsKey) ?? 'null');
        // Older installations saved the five original commands before table insertion was configurable.
        if (saved && typeof saved === 'object') {
          const bindings = { table: defaultShortcuts.table, ...saved };
          if (isNoteShortcuts(bindings)) return bindings;
        }
      } catch { /* An interrupted preference write must not block opening a note. */ }
      return { ...defaultShortcuts };
    },
    saveShortcuts: (value: NoteShortcuts) => write(shortcutsKey, JSON.stringify(value)),
    openNote: (scope: string) => read(openNoteKey(scope)),
    saveOpenNote: (scope: string, id?: string) => write(openNoteKey(scope), id ?? null),
    tree: (scope: string) => read(treeKey(scope)),
    saveTree: (scope: string, value: string) => write(treeKey(scope), value),
    expanded(scope: string): Set<string> {
      try {
        const items: unknown = JSON.parse(read(expandedKey(scope)) ?? '[]');
        if (Array.isArray(items)) return new Set(items.filter(id => typeof id === 'string'));
      } catch { /* A damaged view preference must not prevent access to notes. */ }
      return new Set();
    },
    saveExpanded: (scope: string, ids: Set<string>) => write(expandedKey(scope), JSON.stringify([...ids])),
  };
}

export type NotePreferences = ReturnType<typeof notePreferences>;
