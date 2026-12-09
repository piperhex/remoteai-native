const MIN_LAYOUT_BLANK_LINES = 4;
const MIN_WRAPPED_PROSE_LENGTH = 40;

// Older mail responses can contain text extracted from an HTML template, including
// the differently indented, empty lines between its nested layout elements.
function isLayoutGap(separator: string) {
  const blankLines = separator.split(/\r?\n/).slice(1, -1);
  return blankLines.length >= MIN_LAYOUT_BLANK_LINES && new Set(blankLines.filter(Boolean)).size > 1;
}

function unwrapTemplateParagraph(paragraph: string) {
  const indent = paragraph.match(/^ +/)?.[0];
  if (!indent) return paragraph;
  const lines = paragraph.split(/\r?\n/);
  if (!lines.every(line => line.startsWith(indent) && line[indent.length]?.trim())) return paragraph;
  const content = lines.map(line => line.slice(indent.length));
  // Keep lists, aligned columns and short intentional lines such as addresses.
  const prose = content.every(line => !/\t| {2,}|^(?:[-*•>]|\d+[.)])\s/.test(line))
    && content.slice(0, -1).every(line => line.length >= MIN_WRAPPED_PROSE_LENGTH && line.includes(' '));
  return content.join(prose ? ' ' : '\n');
}

export function displayPlainMailBody(body: string) {
  const parts = body.split(/(\r?\n(?:[ \t]*\r?\n)+)/);
  const gaps = parts.map((part, index) => index % 2 === 1 && isLayoutGap(part));
  if (!gaps.includes(true)) return body;
  return parts.map((part, index) => {
    if (gaps[index]) return parts[index - 1] && parts[index + 1] ? '\n\n' : '';
    return gaps[index - 1] || gaps[index + 1] ? unwrapTemplateParagraph(part) : part;
  }).join('');
}
