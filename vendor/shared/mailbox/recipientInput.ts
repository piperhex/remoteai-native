// Address lists can contain commas inside quoted display names, comments and angle brackets.
function recipientRanges(value: string) {
  const ranges: { start: number; end: number }[] = [];
  let start = 0, quoted = false, comment = 0, angled = false;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if ((quoted || comment) && ch === '\\') { i++; continue; }
    if (!comment && ch === '"') quoted = !quoted;
    if (quoted) continue;
    if (ch === '(') comment++;
    if (ch === ')' && comment) comment--;
    if (comment) continue;
    if (ch === '<') angled = true;
    if (ch === '>') angled = false;
    if (ch === ',' && !angled) {
      ranges.push({ start, end: i });
      start = i + 1;
    }
  }
  return [...ranges, { start, end: value.length }];
}

export function recipientInput(value: string, cursor: number) {
  const ranges = recipientRanges(value);
  const active = ranges.find(range => cursor <= range.end) ?? ranges[ranges.length - 1];
  const token = value.slice(active.start, active.end);
  const query = token.trim().replace(/^.*<([^>]*)>?$/, '$1');
  const selected = new Set(ranges.filter(range => range !== active).map(({ start, end }) => {
    const other = value.slice(start, end).trim();
    return (other.match(/<([^<>]+)>/)?.[1] ?? other.split(/\s*\(/, 1)[0]).trim().toLowerCase();
  }));
  const replace = (email: string) => {
    const prefix = value.slice(0, active.start) + (token.match(/^\s*/)?.[0] ?? '');
    return { value: prefix + email + value.slice(active.end), cursor: prefix.length + email.length };
  };
  return { query, selected, replace };
}
