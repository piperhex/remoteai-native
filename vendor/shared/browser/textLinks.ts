import LinkifyIt from 'linkify-it';
import { pageUrl } from '../provider-market/pageLink';

const linkify = new LinkifyIt({ fuzzyEmail: false });
// A Chinese sentence need not have spaces around a URL. Leave its delimiters in the message.
const candidates = /(?:https?:\/\/|www\.)(?:(?![,;](?:https?:\/\/|www\.))[^\s<>"，。；：！？、（）【】《》“”‘’])+/gi;

export function* webLinks(text: string) {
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
