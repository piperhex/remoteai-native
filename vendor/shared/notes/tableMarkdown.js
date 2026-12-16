// Use the same GFM parser as the editor. A pipe in a code fence must never be an editable table.
function noteTableNodes(editor, markdown) {
  const tables = [];
  function visit(node) {
    if (node.Type === 'NodeTable') tables.push(node);
    else node.Children?.forEach(visit);
  }
  visit(JSON.parse(editor.exportJSON(markdown)));
  return tables;
}

function noteTableFields(line) {
  const cells = [];
  let start = line.startsWith('|') ? 1 : 0;
  for (let i = start; i < line.length; i++) {
    if (line[i] === '\\') i++;
    else if (line[i] === '|') {
      cells.push({ start, end: i, text: line.slice(start, i).trim() });
      start = i + 1;
    }
  }
  if (start < line.length) cells.push({ start, end: line.length, text: line.slice(start).trim() });
  return cells;
}

// Lute returns the table's original lines without blockquote or list prefixes, but no source offsets.
// Resolve identical blocks (including fenced examples) by marking candidate headers in a parse-only copy.
function noteTableHeaders(lines, headers) {
  const candidates = new Map(headers.map(text => [text, []]));
  for (const [line, text] of lines.entries()) {
    const plain = text.trim();
    const nested = plain.replace(/^[\t >]+/, '');
    const item = nested.replace(/^(?:[-+*]|\d+[.)])\s+/, '');
    for (const key of new Set([plain, nested, item])) candidates.get(key)?.push(line);
  }
  return candidates;
}

function noteTableLine({ lines, raw, candidates, identify }) {
  const matches = (part, pos) => {
    const line = lines[pos]?.trimEnd();
    if (!line?.endsWith(part)) return false;
    return /^[\t >]*(?:([-+*]|\d+[.)])\s+)?$/.test(line.slice(0, line.length - part.length));
  };
  const found = candidates.filter(i => raw.every((part, offset) => matches(part, i + offset)));
  if (found.length <= 1) return found[0];
  const line = identify();
  if (found.includes(line)) return line;
}

function taggedNoteHeaders(editor, lines, candidates) {
  const tagged = [...lines];
  for (const i of candidates) tagged[i] = tagged[i].replace(/(\|?\s*)$/, 'NoteRow' + i + 'End$1');
  return noteTableNodes(editor, tagged.join('\n')).map(node => {
    const match = node.Data.split('\n')[0].match(/NoteRow(\d+)End\|?\s*$/);
    return Number(match?.[1]);
  });
}

// Only retain offsets and cell sources for the current buffer. Scrolling and moving the caret
// in split view should never parse the same note on every frame.
const noteTableCache = new WeakMap();
function noteTableSections(editor, markdown) {
  const previous = noteTableCache.get(editor);
  if (previous?.markdown === markdown) return previous.sections;
  const tables = noteTableNodes(editor, markdown).map(node => ({
    raw: node.Data.split('\n').map(line => line.trim()), columns: node.TableAligns.length,
  }));
  if (!tables.length) {
    noteTableCache.set(editor, { markdown, sections: [] });
    return [];
  }
  const lines = markdown.split('\n');
  const offsets = [0];
  for (const text of lines) offsets.push(offsets.at(-1) + text.length + 1);
  const headers = noteTableHeaders(lines, tables.map(table => table.raw[0]));
  const tagged = new Map();
  const sections = tables.map(({ raw, columns }, index) => {
    const candidates = headers.get(raw[0]);
    const identify = () => {
      if (!tagged.has(candidates)) tagged.set(candidates, taggedNoteHeaders(editor, lines, candidates));
      return tagged.get(candidates)[index];
    };
    const line = noteTableLine({ lines, raw, candidates, identify });
    if (line === undefined) return;
    const start = offsets[line];
    const after = offsets[line + raw.length] - 1;
    const end = after - Number(markdown[after - 1] === '\r');
    const prefixes = raw.map((part, i) => lines[line + i].trimEnd().slice(0, -part.length));
    return { index, start, end, raw, prefixes, columns, count: tables.length, crlf: lines[line].endsWith('\r') };
  });
  noteTableCache.set(editor, { markdown, sections });
  return sections;
}

function noteTableSource(editor, markdown, target) {
  const tables = noteTableSections(editor, markdown);
  // Raw HTML can also contain tables. Never apply a preview index to a different Markdown block.
  if (target.count !== undefined && tables.length !== target.count) return;
  if (target.index !== undefined) return tables[target.index];
  const section = tables.find(item => item && target.caret >= item.start && target.caret <= item.end);
  if (!section) return;
  const before = markdown.slice(section.start, target.caret);
  const offset = before.split('\n').length - 1;
  const pos = before.length - before.lastIndexOf('\n') - 1 - section.prefixes[offset].length;
  const cells = noteTableFields(section.raw[offset]);
  const field = cells.findIndex(cell => pos <= cell.end);
  return { ...section, offset, row: Math.max(0, offset - 1), column: field < 0 ? section.columns - 1 : field };
}

function noteMarkdownGrid({ raw, columns }) {
  const rows = raw.map(line => noteTableFields(line).map(cell => cell.text));
  const [markers] = rows.splice(1, 1);
  const alignment = markers.map(marker => {
    if (marker.startsWith(':')) return marker.endsWith(':') ? 'center' : 'left';
    return marker.endsWith(':') ? 'right' : null;
  });
  // Do not discard extra values in irregular imported rows, even when the preview hides them.
  for (const row of rows) while (row.length < columns) row.push('');
  return { rows, alignment };
}

function noteNewTable(rows, columns) {
  const headers = Array.from({ length: columns }, (_, i) => 'col' + (i + 1));
  const body = Array.from({ length: rows - 1 }, () => Array(columns).fill(''));
  return { rows: [headers, ...body], alignment: Array(columns).fill(null) };
}

// Source columns are measured in monospace cells, including Markdown escapes and inline markup.
const noteMinColumnWidth = 4;
function noteFieldWidth(text) {
  if (/^[\x20-\x7e]*$/.test(text)) return text.length;
  let width = 0;
  for (const char of text) {
    if (/[\p{M}\u200b-\u200d]/u.test(char)) continue;
    const wide = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff01-\uff60\uffe0-\uffe6]/u;
    width += wide.test(char) || /[\p{Emoji_Presentation}\p{Script=Han}]/u.test(char) ? 2 : 1;
  }
  return width;
}

function noteColumnMarker(align, width) {
  const left = align === 'left' || align === 'center' ? ':' : '';
  const right = align === 'right' || align === 'center' ? ':' : '';
  return left + '-'.repeat(width - left.length - right.length) + right;
}

function notePaddedField(text, align, padding) {
  if (padding <= 0) return text;
  let before = 0;
  if (align === 'right') before = padding;
  if (align === 'center') before = Math.floor(padding / 2);
  return ' '.repeat(before) + text + ' '.repeat(padding - before);
}

function noteMarkdownLines({ rows, alignment }) {
  const line = fields => '| ' + fields.join(' | ') + ' |';
  const widths = alignment.map(() => noteMinColumnWidth);
  let contentWidth = 0;
  const lengths = rows.map(row => row.map((text, i) => {
    const length = noteFieldWidth(text);
    contentWidth += length;
    widths[i] = Math.max(widths[i] ?? noteMinColumnWidth, length);
    return length;
  }));
  // A single large pasted value must not multiply into megabytes of padding on every other row.
  const paddedWidth = widths.reduce((sum, width) => sum + width, 0) * (rows.length + 1);
  if (paddedWidth - contentWidth > 1024 * 1024) widths.fill(noteMinColumnWidth);
  const lines = rows.map((row, r) => line(row.map((text, c) =>
    notePaddedField(text, alignment[c], widths[c] - lengths[r][c]))));
  lines.splice(1, 0, line(alignment.map((align, i) => noteColumnMarker(align, widths[i]))));
  return lines;
}

// Vditor shortens an empty column's delimiter to a single dash. Format only parsed GFM tables
// when saving rich edits or entering split view. Fenced examples and other blocks stay untouched.
function noteFormattedTables(editor, markdown) {
  if (!markdown.includes('|')) return markdown;
  const sections = noteTableSections(editor, markdown);
  let result = '';
  let start = 0;
  for (const section of sections) {
    if (!section) continue;
    const lines = noteMarkdownLines(noteMarkdownGrid(section));
    const table = notePrefixedTable(lines, section.prefixes);
    result += markdown.slice(start, section.start) + (section.crlf ? table.replaceAll('\n', '\r\n') : table);
    start = section.end;
  }
  return result + markdown.slice(start);
}

function notePrefixedTable(lines, prefixes = []) {
  return lines.map((line, i) => (prefixes[i] ?? prefixes[1] ?? '') + line).join('\n');
}

function noteTableOffset(lines, prefixes, { row, column }) {
  const index = row ? row + 1 : 0;
  const before = notePrefixedTable(lines.slice(0, index), prefixes);
  const cell = noteTableFields(lines[index])[column];
  const left = (before ? before.length + 1 : 0) + (prefixes[index] ?? prefixes[1] ?? '').length;
  const start = left + cell.start + (cell.text ? lines[index].slice(cell.start).indexOf(cell.text) : 1);
  return { start, end: start + cell.text.length };
}

function noteCellSelection(input, section) {
  const { offset, column, raw, prefixes, columns } = section;
  if (offset === 1 || column >= columns) return;
  const line = raw[offset];
  if (!line.startsWith('|') || !line.endsWith('|')) return;
  const fields = noteTableFields(line);
  if (fields.length !== columns) return;
  const { start, text } = fields[column];
  const lineStart = input.value.lastIndexOf('\n', input.selectionStart - 1) + 1;
  const field = lineStart + prefixes[offset].length + start;
  if (!text) return { from: 0, to: 0 };
  const left = field + line.slice(start).indexOf(text);
  const from = input.selectionStart - left;
  const to = input.selectionEnd - left;
  if (from >= 0 && to <= text.length) return { from, to };
}

// Keep the selection relative to the edited text as right/center padding changes around it.
function reflowNoteSourceCell(editor, input) {
  const { value, selectionStart: caret } = input;
  const end = value.indexOf('\n', caret);
  if (!value.slice(value.lastIndexOf('\n', caret - 1) + 1, end < 0 ? undefined : end).includes('|')) return;
  const section = noteTableSource(editor, value, { caret });
  const selection = section && noteCellSelection(input, section);
  if (!selection) return;
  const lines = noteMarkdownLines(noteMarkdownGrid(section));
  const text = notePrefixedTable(lines, section.prefixes);
  if (value.slice(section.start, section.end) === text) return;
  const offset = section.start + noteTableOffset(lines, section.prefixes, section).start;
  input.setRangeText(text, section.start, section.end);
  input.setSelectionRange(offset + selection.from, offset + selection.to);
}

function noteSourceCellEdit(input, event) {
  const { value, selectionStart: start, selectionEnd: end } = input;
  const selected = value.slice(start, end);
  if (/[\n|]/.test(selected)) return false;
  if (event.inputType === 'insertText') return event.data && !/[\n|]|\s$/.test(event.data);
  if (event.inputType === 'deleteContentBackward') return /[^\s|]/.test(selected || value[start - 1] || '');
  if (event.inputType === 'deleteContentForward') return /[^\s|]/.test(selected || value[end] || '');
  return false;
}

function bindNoteSourceCells(editor) {
  const input = editor.vditor.sv.element;
  let editing = false;
  // Work before Vditor snapshots the edit. Leave pasted documents, separators and IME candidates alone.
  input.addEventListener('beforeinput', event => {
    editing = !event.isComposing && noteSourceCellEdit(input, event);
  });
  input.addEventListener('input', event => {
    if (editing && !event.isComposing) reflowNoteSourceCell(editor, input);
    editing = false;
  }, true);
  input.addEventListener('compositionend', event => {
    if (event.data && !/[\n|]/.test(event.data)) reflowNoteSourceCell(editor, input);
  }, true);
}

function swapNoteFields(fields, from, to) {
  [fields[from], fields[to]] = [fields[to], fields[from]];
}

// Alignment travels with its column, including when a new column has no explicit alignment.
function changeNoteColumn({ rows, alignment }, column, action) {
  if (action === 'before' || action === 'after') {
    if (action === 'after') column++;
    alignment.splice(column, 0, null);
    for (const fields of rows) fields.splice(column, 0, '');
  } else if (action === 'deleteColumn') {
    alignment.splice(column, 1);
    for (const fields of rows) fields.splice(column, 1);
    column = Math.min(column, alignment.length - 1);
  } else if (action === 'left' || action === 'right') {
    const next = column + (action === 'left' ? -1 : 1);
    swapNoteFields(alignment, column, next);
    for (const fields of rows) swapNoteFields(fields, column, next);
    column = next;
  }
  return column;
}

const noteColumnActions = { alignLeft: 'left', alignCenter: 'center', alignRight: 'right' };

function resizeNoteGrid({ rows, alignment }, target, size) {
  rows.length = Math.min(rows.length, size.rows);
  while (rows.length < size.rows) rows.push([]);
  alignment.length = Math.min(alignment.length, size.columns);
  while (alignment.length < size.columns) alignment.push(null);
  for (const row of rows) {
    row.length = Math.min(row.length, size.columns);
    while (row.length < size.columns) row.push('');
  }
  return { row: Math.min(target.row, size.rows - 1), column: Math.min(target.column, size.columns - 1) };
}

// Both Markdown fields and rich DOM cells move as whole values.
function changeNoteTable(grid, { row, column }, action) {
  const { rows, alignment } = grid;
  if (action.type === 'resize') return resizeNoteGrid(grid, { row, column }, action);
  if (noteColumnActions[action]) alignment[column] = noteColumnActions[action];
  else if (action === 'above' || action === 'below') {
    if (action === 'below') row++;
    rows.splice(row, 0, Array(alignment.length).fill(''));
  } else if (action === 'up' || action === 'down') {
    const next = row + (action === 'up' ? -1 : 1);
    swapNoteFields(rows, row, next);
    row = next;
  } else if (action === 'deleteRow') {
    rows.splice(row, 1);
    row = Math.min(row, rows.length - 1);
  } else column = changeNoteColumn(grid, column, action);
  return { row, column };
}
