import { Marked } from 'marked';
import { displayPlainMailBody } from './plainText';
import { sanitizeMailContent, sanitizeMailHtml } from './richText';

const markdown = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    // Angle-bracket links are Markdown. Literal HTML in a text part belongs to the sender's prose.
    html: ({ text }) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
  },
});

export function renderMailBody(body: string, html?: string): string {
  if (html) {
    const content = sanitizeMailContent(html, true);
    if (content.querySelector('img, table, center, font, [style], [bgcolor]')) {
      if (content.textContent?.trim() || content.querySelector('img')) {
        return '<div class="mail-template">' + content.innerHTML + '</div>';
      }
    } else if (content.textContent?.trim()) return content.innerHTML;
  }
  return sanitizeMailHtml(markdown.parse(displayPlainMailBody(body), { async: false }));
}
