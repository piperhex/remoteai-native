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
function noteTableLine({ editor, lines, index, raw }) {
  const candidates = [];
  const matches = (part, pos) => {
    const line = lines[pos]?.trimEnd();
    if (!line?.endsWith(part)) return false;
    return /^[\t >]*(?:([-+*]|\d+[.)])\s+)?$/.test(line.slice(0, line.length - part.length));
  };
  for (let i = 0; i <= lines.length - raw.length; i++) {
    if (raw.every((part, offset) => matches(part, i + offset))) candidates.push(i);
  }
  if (candidates.length <= 1) return candidates[0];
  const tagged = [...lines];
  for (const i of candidates) tagged[i] = tagged[i].replace(/(\|?\s*)$/, 'NoteRow' + i + 'End$1');
  const header = noteTableNodes(editor, tagged.join('\n'))[index]?.Data?.split('\n')[0];
  const match = header?.match(/NoteRow(\d+)End\|?\s*$/);
  if (match) return candidates.find(i => i === Number(match[1]));
}

function noteTableSection(lines, line, raw, index) {
  const start = line ? lines.slice(0, line).join('\n').length + 1 : 0;
  const text = lines.slice(line, line + raw.length).join('\n');
  // Leave the line break immediately after the table intact, including its CR on Windows.
  const end = start + text.length - Number(text.endsWith('\r'));
  const prefixes = raw.map((part, i) => lines[line + i].trimEnd().slice(0, -part.length));
  return { index, start, end, raw, prefixes, crlf: text.includes('\r\n') };
}

function noteTableCaret(section, offset, pos) {
  const cells = noteTableFields(section.raw[offset]);
  const field = cells.findIndex(cell => pos <= section.prefixes[offset].length + cell.end);
  return { ...section, row: Math.max(0, offset - 1), column: field < 0 ? section.columns - 1 : field };
}

function noteTableSource(editor, markdown, target) {
  const lines = markdown.split('\n');
  const tables = noteTableNodes(editor, markdown);
  // Raw HTML can also contain tables. Never apply a preview index to a different Markdown block.
  if (target.count !== undefined && tables.length !== target.count) return;
  const caretLine = target.caret === undefined ? -1 : markdown.slice(0, target.caret).split('\n').length - 1;
  for (const [index, node] of tables.entries()) {
    if (target.index !== undefined && target.index !== index) continue;
    const raw = node.Data.split('\n').map(line => line.trim());
    if (caretLine >= 0 && !raw.some(line => lines[caretLine]?.trimEnd().endsWith(line))) continue;
    const line = noteTableLine({ editor, lines, index, raw });
    if (line === undefined) continue;
    if (caretLine >= 0 && (caretLine < line || caretLine >= line + raw.length)) continue;
    const section = noteTableSection(lines, line, raw, index);
    section.columns = node.TableAligns.length;
    if (caretLine < 0) return section;
    const pos = target.caret - markdown.slice(0, target.caret).lastIndexOf('\n') - 1;
    return noteTableCaret(section, caretLine - line, pos);
  }
}

function noteMarkdownGrid({ raw, columns }) {
  const rows = raw.map(line => noteTableFields(line).map(cell => cell.text));
  const [alignment] = rows.splice(1, 1);
  // Do not discard extra values in irregular imported rows, even when the preview hides them.
  for (const row of rows) while (row.length < columns) row.push('');
  return { rows, alignment };
}

function noteNewTable(rows, columns) {
  const headers = Array.from({ length: columns }, (_, i) => 'col' + (i + 1));
  const body = Array.from({ length: rows - 1 }, () => Array(columns).fill(''));
  return { rows: [headers, ...body], alignment: Array(columns).fill('---') };
}

function noteMarkdownLines({ rows, alignment }) {
  const line = fields => '| ' + fields.join(' | ') + ' |';
  const lines = rows.map(line);
  lines.splice(1, 0, line(alignment));
  return lines;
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

function swapNoteFields(fields, from, to) {
  [fields[from], fields[to]] = [fields[to], fields[from]];
}

// Alignment travels with its column, including when a new column has no explicit alignment.
function changeNoteColumn({ rows, alignment }, column, action) {
  if (action === 'before' || action === 'after') {
    if (action === 'after') column++;
    alignment.splice(column, 0, '---');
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

// Both Markdown fields and rich DOM cells move as whole values.
function changeNoteTable(grid, { row, column }, action) {
  const { rows, alignment } = grid;
  if (action === 'above' || action === 'below') {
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
