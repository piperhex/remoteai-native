import { parseFileReference } from './fileReference';

export const FILE_CITATION = ':codex-file-citation{';

/** Read quoted attributes before Markdown can interpret punctuation in a filename. */
export function readFileCitation(text: string, start: number) {
  const attribute = /\s*([\w-]+)\s*=\s*"((?:\\[^\r\n]|[^"\\\r\n])*)"(?=\s|\})/y;
  let end = start + FILE_CITATION.length;
  let path: string | undefined;
  attribute.lastIndex = end;
  let match: RegExpExecArray | null;
  while ((match = attribute.exec(text))) {
    end = attribute.lastIndex;
    if (match[1] !== 'path') continue;
    if (path !== undefined) return;
    path = match[2].replace(/\\(["\\])/g, '$1');
  }
  const closing = /\s*\}/y;
  closing.lastIndex = end;
  if (!closing.test(text) || !path?.trim() || /[\x00-\x1f\x7f]/.test(path)) return;

  // A path attribute is a filesystem string. Only a file URL has percent-encoded segments.
  const href = /^file:/i.test(path) ? path : path.replaceAll('%', '%25');
  const file = parseFileReference(href);
  const name = file?.path.split(/[\\/]/).at(-1);
  if (!file || !name || name === '.' || name === '..' || /[\x00-\x1f\x7f]/.test(file.path)) return;
  const label = name.replace(/[\\[\]`*_~$<>&|]/g, '\\$&');
  const destination = href.replace(/[\s\\<>&|`]/g, encodeURIComponent);
  return { end: closing.lastIndex, markdown: `[${label}](<${destination}>)` };
}
