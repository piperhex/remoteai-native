import { folderPreferences, safeStorage, type PreferenceStorage } from '../library/preferences';
import { defaultShortcuts, isNoteShortcuts, type NoteShortcuts } from './shortcuts';

const modeKey = 'remoteai:notes:editor-mode';
const splitKey = (mobile: boolean) => 'remoteai:notes:source-' + (mobile ? 'height' : 'width');
const shortcutsKey = 'remoteai:notes:shortcuts';
const writingKey = 'remoteai:notes:writing';
const openNoteKey = (scope: string) => 'remoteai:notes:open:' + scope;
type EditorMode = 'wysiwyg' | 'ir' | 'sv';

export function isEditorMode(value: unknown): value is EditorMode {
  return value === 'wysiwyg' || value === 'ir' || value === 'sv';
}

export const minNoteSplit = 0.1;

export interface NoteWriting { focus: boolean; typewriter: boolean }

export function isNoteWriting(value: unknown): value is NoteWriting {
  return !!value && typeof value === 'object' && Object.keys(value).length === 2 &&
    'focus' in value && typeof value.focus === 'boolean' &&
    'typewriter' in value && typeof value.typewriter === 'boolean';
}

export function isNoteSplit(value: unknown): value is number {
  return typeof value === 'number' && value >= minNoteSplit && value <= 1 - minNoteSplit;
}

export function notePreferences(storage: PreferenceStorage) {
  const { read, write } = safeStorage(storage);
  return {
    ...folderPreferences('notes', storage),
    mode(): EditorMode {
      const saved = read(modeKey);
      return isEditorMode(saved) ? saved : 'ir';
    },
    saveMode: (mode: EditorMode) => write(modeKey, mode),
    writing(): NoteWriting {
      try {
        const saved: unknown = JSON.parse(read(writingKey) ?? 'null');
        if (isNoteWriting(saved)) return saved;
      } catch { /* A damaged preference must not prevent opening the note. */ }
      return { focus: false, typewriter: false };
    },
    saveWriting(value: NoteWriting) {
      if (isNoteWriting(value)) write(writingKey, JSON.stringify(value));
    },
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
        // Older installations predate configurable table insertion and block movement.
        if (saved && typeof saved === 'object') {
          const { table, moveUp, moveDown } = defaultShortcuts;
          const bindings = { table, moveUp, moveDown, ...saved };
          if (isNoteShortcuts(bindings)) return bindings;
        }
      } catch { /* An interrupted preference write must not block opening a note. */ }
      return { ...defaultShortcuts };
    },
    saveShortcuts: (value: NoteShortcuts) => write(shortcutsKey, JSON.stringify(value)),
    openNote: (scope: string) => read(openNoteKey(scope)),
    saveOpenNote: (scope: string, id?: string) => write(openNoteKey(scope), id ?? null),
  };
}

export type NotePreferences = ReturnType<typeof notePreferences>;
