import { localeForLanguage, type Language } from '../localization/language';
import { displayText } from '../localization/messages';
import { pageUrl } from '../provider-market/pageLink';
import { webLinks } from '../browser/textLinks';
import { bookmarkMessage } from './editorBookmark';
import { isEditorMode, isNoteSplit, isNoteWriting, minNoteSplit } from './preferences';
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

const tableCellLimit = 10_000;

function tableLabels() {
  return {
    title: displayText('client.notes.insertTable'), menu: displayText('client.notes.tableMenu'),
    resize: displayText('client.notes.tableResize'), apply: displayText('client.notes.tableApply'),
    shrink: displayText('client.notes.tableShrink'), shrinkWarning: displayText('client.notes.tableShrinkWarning'),
    alignLeft: displayText('client.notes.tableAlignLeft'), alignCenter: displayText('client.notes.tableAlignCenter'),
    alignRight: displayText('client.notes.tableAlignRight'), more: displayText('client.notes.tableMore'),
    rows: displayText('client.notes.tableRows'), columns: displayText('client.notes.tableColumns'),
    insert: displayText('client.notes.tableInsert'), cancel: displayText('client.notes.cancel'),
    limit: displayText('client.notes.tableLimit', { limit: tableCellLimit }),
    above: displayText('client.notes.tableAbove'), below: displayText('client.notes.tableBelow'),
    before: displayText('client.notes.tableBefore'), after: displayText('client.notes.tableAfter'),
    up: displayText('client.notes.tableUp'), down: displayText('client.notes.tableDown'),
    left: displayText('client.notes.tableLeft'), right: displayText('client.notes.tableRight'),
    deleteRow: displayText('client.notes.tableDeleteRow'), deleteColumn: displayText('client.notes.tableDeleteColumn'),
    copy: displayText('client.notes.tableCopy'), format: displayText('client.notes.tableFormat'),
    formatted: displayText('client.notes.tableFormatted'), remove: displayText('client.notes.tableDelete'),
    unavailable: displayText('client.notes.tableUnavailable'),
  };
}

function readingLabels(language: Language) {
  const label = (key: string) => displayText('client.notes.' + key, undefined, language);
  const search = (key: string) => displayText('client.projectBrowser.' + key, undefined, language);
  return {
    find: search('find'), previous: search('previous'), next: search('next'), matchCase: search('matchCase'),
    currentMatch: search('currentMatch'), close: search('close'),
    copyCode: displayText('client.chat.copyCode', undefined, language),
    copied: displayText('client.chat.copied', undefined, language),
    copyFailed: displayText('client.chat.copyFailedSelectTheTextAndCopyItManually', undefined, language),
    outline: label('outline'), emptyOutline: label('emptyOutline'), statistics: label('statistics'),
    document: label('document'), selection: label('selection'), words: label('words'),
    characters: label('characters'), lines: label('lines'), readingTime: label('readingTime'),
    minutes: displayText('client.notes.minutes', { minutes: '{minutes}' }, language),
    writingModes: label('writingModes'), focus: label('focusMode'), focusHint: label('focusHint'),
    typewriter: label('typewriterMode'), typewriterHint: label('typewriterHint'),
  };
}

export function editorSettings(language: Language, dark: boolean, size: number) {
  return {
    locale: localeForLanguage(language).replace('-', '_'), dark, size,
    label: displayText('client.notes.editor'), placeholder: displayText('client.notes.bodyHint'),
    dividerLabel: displayText('client.projectBrowser.resizeEditorPanes'), minNoteSplit,
    highlight: displayText('client.notes.highlight'),
    shortcutOptions, tableLabels: tableLabels(), tableCellLimit, readingLabels: readingLabels(language),
    shortcutLabels: {
      title: displayText('client.notes.shortcuts'), hint: displayText('client.notes.shortcutHint'),
      toggle: displayText('client.notes.toggleMode'), pair: displayText('client.notes.modePair'),
      table: displayText('client.notes.insertTable'),
      moveUp: displayText('client.conversation.moveUp'), moveDown: displayText('client.conversation.moveDown'),
      save: displayText('client.notes.saveNote'), modifiers: displayText('client.notes.shortcutModifiers'),
      key: displayText('client.notes.shortcutKey'), conflict: displayText('client.notes.shortcutConflict'),
      invalid: displayText('client.notes.shortcutInvalid'), reset: displayText('client.notes.shortcutReset'),
      cancel: displayText('client.notes.cancel'), apply: displayText('client.notes.shortcutSave'),
    },
  };
}

function textLink(data: object) {
  if (!('text' in data) || typeof data.text !== 'string' || data.text.length > 8192) return;
  if (!('offset' in data) || typeof data.offset !== 'number' || !Number.isInteger(data.offset)) return;
  for (const { start, end, url } of webLinks(data.text)) {
    if (start <= data.offset && data.offset < end) return { type: 'openLink', url } as const;
  }
}

function explicitLink(data: object) {
  if (!('url' in data) || typeof data.url !== 'string' || !/^https?:\/\/[^/?#]/i.test(data.url)) return;
  const url = pageUrl(data.url);
  if (url) return { type: 'openLink', url: url.href } as const;
}

export async function copyNoteCode(write: (text: string) => Promise<unknown>, text: string) {
  try {
    return (await write(text)) !== false;
  } catch {
    return false;
  }
}

export function editorMessage(data: unknown) {
  if (!data || typeof data !== 'object' || !('type' in data)) return;
  if (data.type === 'ready' || data.type === 'failed' || data.type === 'save') return { type: data.type } as const;
  if (data.type === 'openLink') return explicitLink(data);
  if (data.type === 'bookmark') return bookmarkMessage(data);
  if (data.type === 'textLink') return textLink(data);
  if (data.type === 'copyCode' && 'text' in data && typeof data.text === 'string' && data.text.length) {
    return { type: 'copyCode', text: data.text } as const;
  }
  if (data.type === 'mode' && 'mode' in data && isEditorMode(data.mode)) {
    return { type: data.type, mode: data.mode } as const;
  }
  if (data.type === 'writing' && 'writing' in data && isNoteWriting(data.writing)) {
    return { type: data.type, writing: data.writing } as const;
  }
  if (data.type === 'split' && 'ratio' in data && isNoteSplit(data.ratio)) {
    return { type: data.type, ratio: data.ratio } as const;
  }
  if (data.type === 'shortcuts' && 'shortcuts' in data && isNoteShortcuts(data.shortcuts)) {
    return { type: data.type, shortcuts: data.shortcuts } as const;
  }
  if (data.type === 'editorDialog' && 'open' in data && typeof data.open === 'boolean') {
    return { type: data.type, open: data.open } as const;
  }
  if (!('markdown' in data) || typeof data.markdown !== 'string') return;
  if (data.type === 'copyTable') {
    const [header, separator] = data.markdown.split('\n', 2);
    if (!separator?.includes('-') || /[^-:\s|]/.test(separator)) return;
    if (!header.includes('|') && !separator.includes('|')) return;
    return { type: data.type, markdown: data.markdown } as const;
  }
  if (data.type === 'input') {
    return { type: data.type, markdown: data.markdown } as const;
  }
}
