import { webLinks } from '../browser/textLinks';

const labelBeforeLink = /\[([^[\]\r\n]+)\]\($/;

export interface LoungeTextPart { text: string; url?: string }

/** Recognize web links without interpreting the rest of the message as HTML or Markdown. */
export function loungeTextParts(text: string): LoungeTextPart[] {
  const parts: LoungeTextPart[] = [];
  let cursor = 0;
  for (const { start, end, raw, url } of webLinks(text)) {
    const before = text.slice(cursor, start);
    const label = text[end] === ')' ? labelBeforeLink.exec(before) : null;
    const prefix = label ? before.slice(0, label.index) : before;
    if (prefix) parts.push({ text: prefix });
    parts.push({ text: label?.[1] ?? raw, url });
    cursor = end + (label ? 1 : 0);
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return parts;
}
