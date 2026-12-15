import { localeForLanguage, type Language } from '../localization/language';
import { displayText } from '../localization/messages';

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
  };
}

export function editorMessage(data: unknown) {
  if (!data || typeof data !== 'object' || !('type' in data)) return;
  if (data.type === 'ready' || data.type === 'failed' || data.type === 'save') return { type: data.type };
  if (data.type === 'input' && 'markdown' in data && typeof data.markdown === 'string') {
    return { type: data.type, markdown: data.markdown };
  }
}
