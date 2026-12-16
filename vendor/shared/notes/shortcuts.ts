export const defaultShortcuts = {
  toggle: 'Ctrl+/', bold: 'Ctrl+B', italic: 'Ctrl+I', strike: 'Ctrl+D', table: 'Ctrl+T', save: 'Ctrl+S',
};

export type NoteShortcuts = typeof defaultShortcuts;

const codes: Record<string, string> = {
  ...Object.fromEntries(Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', key => ['Key' + key, key])),
  ...Object.fromEntries(Array.from('0123456789', key => ['Digit' + key, key])),
  Slash: '/', NumpadDivide: '/', Period: '.', Comma: ',', Semicolon: ';', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Backquote: '`', Minus: '-', Equal: '=',
};
const keys = [...new Set(Object.values(codes))];
const modifiers = ['Ctrl', 'Ctrl+Shift', 'Ctrl+Alt', 'Ctrl+Alt+Shift', 'Alt', 'Alt+Shift',
  'Cmd', 'Cmd+Shift', 'Cmd+Alt', 'Cmd+Alt+Shift'];

// Keep editing, navigation and Vditor's heading and direct mode commands available.
const reserved = ['Ctrl', 'Cmd'].flatMap(mod => [
  ...Array.from('ACGHJKLMNORUVWXYZ;-=0123456789', key => mod + '+' + key),
  ...Array.from('HVZ', key => mod + '+Shift+' + key),
  ...Array.from('123456789', key => mod + '+Alt+' + key),
]);

export const shortcutOptions = { keys, codes, modifiers, reserved, defaults: defaultShortcuts };

export function matchesShortcut(event: KeyboardEvent, shortcut: string) {
  if (event.isComposing || event.keyCode === 229 || event.getModifierState('AltGraph')) return false;
  const key = codes[event.code] ?? event.key.toUpperCase();
  const parts = shortcut.split('+');
  return key === parts.at(-1) && event.ctrlKey === parts.includes('Ctrl') && event.metaKey === parts.includes('Cmd')
    && event.altKey === parts.includes('Alt') && event.shiftKey === parts.includes('Shift');
}

export function isNoteShortcuts(value: unknown): value is NoteShortcuts {
  if (!value || typeof value !== 'object') return false;
  const entries = Object.entries(value);
  const used = new Set(reserved);
  if (entries.length !== Object.keys(defaultShortcuts).length) return false;
  for (const [action, shortcut] of entries) {
    if (!Object.keys(defaultShortcuts).includes(action) || typeof shortcut !== 'string' || used.has(shortcut)) {
      return false;
    }
    if (shortcut.slice(-2, -1) !== '+' || !keys.includes(shortcut.slice(-1)) ||
      !modifiers.includes(shortcut.slice(0, -2))) {
      return false;
    }
    used.add(shortcut);
  }
  return true;
}
