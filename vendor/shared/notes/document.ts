import { localeForLanguage, type Language } from '../localization/language';
import { displayText } from '../localization/messages';
import { isEditorMode } from './preferences';
import { isNoteShortcuts, shortcutOptions } from './shortcuts';

interface EditorDocument {
  nonce: string;
  script?: string;
  url?: string;
  scrollbar?: string;
}

export function noteDocument({ nonce, script, url, scrollbar = '' }: EditorDocument) {
  const executable = url ? `src="${url.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"` : '';
  const code = script?.replace(/<\/script/gi, '<\\/script') ?? '';
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none';
script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:">
<style id="note-styles"></style><style id="note-dark" media="not all"></style><style>${scrollbar}</style>
</head><body><div id="editor"></div><script nonce="${nonce}" ${executable}>${code}</script></body></html>`;
}

export function editorSettings(language: Language, dark: boolean, size: number) {
  return {
    locale: localeForLanguage(language).replace('-', '_'), dark, size,
    label: displayText('client.notes.editor'), placeholder: displayText('client.notes.bodyHint'),
    shortcutOptions,
    shortcutLabels: {
      title: displayText('client.notes.shortcuts'), hint: displayText('client.notes.shortcutHint'),
      toggle: displayText('client.notes.toggleMode'), pair: displayText('client.notes.modePair'),
      save: displayText('client.notes.saveNote'), modifiers: displayText('client.notes.shortcutModifiers'),
      key: displayText('client.notes.shortcutKey'), conflict: displayText('client.notes.shortcutConflict'),
      invalid: displayText('client.notes.shortcutInvalid'), reset: displayText('client.notes.shortcutReset'),
      cancel: displayText('client.notes.cancel'), apply: displayText('client.notes.shortcutSave'),
    },
  };
}

export function editorMessage(data: unknown) {
  if (!data || typeof data !== 'object' || !('type' in data)) return;
  if (data.type === 'ready' || data.type === 'failed' || data.type === 'save') return { type: data.type } as const;
  if (data.type === 'mode' && 'mode' in data && isEditorMode(data.mode)) {
    return { type: data.type, mode: data.mode } as const;
  }
  if (data.type === 'shortcuts' && 'shortcuts' in data && isNoteShortcuts(data.shortcuts)) {
    return { type: data.type, shortcuts: data.shortcuts } as const;
  }
  if (data.type === 'shortcutDialog' && 'open' in data && typeof data.open === 'boolean') {
    return { type: data.type, open: data.open } as const;
  }
  if (data.type === 'input' && 'markdown' in data && typeof data.markdown === 'string') {
    return { type: data.type, markdown: data.markdown } as const;
  }
}
