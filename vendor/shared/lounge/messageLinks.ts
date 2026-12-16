import LinkifyIt from 'linkify-it';
import { pageUrl } from '../provider-market/pageLink';

const linkify = new LinkifyIt({ fuzzyEmail: false });
// A Chinese sentence need not have spaces around a URL. Leave its delimiters in the message.
const candidates = /(?:https?:\/\/|www\.)(?:(?![,;](?:https?:\/\/|www\.))[^\s<>"，。；：！？、（）【】《》“”‘’])+/gi;
const labelBeforeLink = /\[([^[\]\r\n]+)\]\($/;

export interface LoungeTextPart { text: string; url?: string }

function* webLinks(text: string) {
  for (const candidate of text.matchAll(candidates)) {
    // A segment can contain multiple adjacent labeled links, or a single URL with another URL in its query.
    for (const match of linkify.match(candidate[0]) ?? []) {
      if (!/^(?:https?:\/\/|www\.)/i.test(match.raw)) continue;
      const start = candidate.index + match.index;
      if (start && /[\w@/]/.test(text[start - 1])) continue;
      const url = match.schema ? match.url : 'https://' + match.raw;
      if (pageUrl(url)) yield { start, end: candidate.index + match.lastIndex, raw: match.raw, url };
    }
  }
}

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
