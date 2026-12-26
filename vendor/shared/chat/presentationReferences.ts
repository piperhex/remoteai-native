import { isPresentation } from '../file-preview/office/format';
import { parseFileReference } from './fileReference';
import { FILE_CITATION } from './fileCitation';

interface Part { text: string; href?: string }
const words = /["'“‘\x60]([^"'“”‘’\x60\r\n]+\.pptx?)["'”’\x60]|[^\s<>"'\x60|,;!?()[\]{}，。；：！？、（）【】《》“”‘’]+/gi;

/** Scan only Markdown text and whole inline filenames. Leave links, fenced code and math to the parser. */
export function presentationReferences(text: string, code = false) {
  if (!/\.ppt/i.test(text) || text.includes(FILE_CITATION) || /^ {0,3}(?:\x60{3}|~{3})/m.test(text)) return;
  const parts: Part[] = [];
  let end = 0;
  for (const token of text.matchAll(code ? /^.+$/g : words)) {
    const label = code ? token[0] : token[1] ?? token[0].replace(/\.$/, '');
    if (!isPresentation(label) || /[\x00-\x1f<>|"?*]/.test(label)) continue;
    const href = /^file:/i.test(label) ? label : label.replaceAll('%', '%25');
    const file = parseFileReference(href);
    if (!file || !isPresentation(file.path) || !/[^\\/]\.pptx?$/i.test(file.path)) continue;
    const start = token.index + (token[1] ? 1 : 0);
    if (start > end) parts.push({ text: text.slice(end, start) });
    parts.push({ text: label, href });
    end = start + label.length;
  }
  if (!parts.length) return;
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}
