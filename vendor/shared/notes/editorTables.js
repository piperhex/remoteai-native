// The editor owns selection and undo. Keep a table action atomic even if the previous keystroke
// is still waiting for Vditor's delayed undo snapshot.
function noteTableEdit(editor, flush, edit) {
  const state = editor.vditor;
  const mode = state.currentMode;
  const input = state[mode].element;
  const content = mode === 'sv' ? input.value : input.innerHTML;
  const last = state.undo[mode].lastText.replace('<wbr>', '');
  if (!state.undo[mode].undoStack.length || content !== last) state.undo.addToUndoStack(state);
  edit();
  clearTimeout(state[mode].processTimeoutId);
  clearTimeout(state[mode].afterRenderTimeoutId);
  state.undo.addToUndoStack(state);
  flush();
}

function noteTableFocus(element, select = false) {
  const range = document.createRange();
  range.selectNodeContents(element);
  if (!select) range.collapse(true);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function noteTableBookmark(editor) {
  const mode = editor.getCurrentMode();
  const input = editor.vditor[mode].element;
  if (mode === 'sv') {
    const caret = input.selectionEnd;
    const table = input.value.includes('|') && noteTableSource(editor, input.value, { caret });
    return { mode, input, offset: table ? table.end : caret };
  }
  const selection = window.getSelection();
  const range = document.createRange();
  const inside = selection.rangeCount && input.contains(selection.getRangeAt(0).commonAncestorContainer);
  const original = inside ? selection.getRangeAt(0).cloneRange() : null;
  range.selectNodeContents(input);
  if (original) range.setEnd(original.endContainer, original.endOffset);
  range.collapse(false);
  const restore = () => {
    if (!original || !document.hasFocus() || !input.isConnected) return;
    selection.removeAllRanges();
    selection.addRange(original);
  };
  return { mode, input, range, restore };
}

function noteRichTable(grid, mode) {
  const table = document.createElement('table');
  table.dataset.block = '0';
  if (mode === 'ir') table.dataset.type = 'table';
  const header = table.createTHead();
  const body = grid.rows.length > 1 && table.createTBody();
  grid.rows.forEach((fields, index) => {
    const row = (index ? body : header).insertRow();
    fields.forEach((value, column) => {
      const cell = noteControl(row, index ? 'td' : 'th');
      const align = grid.alignment[column];
      if (align && align !== '---') cell.setAttribute('align', align);
      if (Array.isArray(value)) cell.append(...value);
      else cell.textContent = value || ' ';
    });
  });
  return table;
}

function placeNoteTable({ input, range }, table) {
  if (!input.contains(range.startContainer)) return input.append(table);
  if (range.startContainer === input) return range.insertNode(table);
  let block = range.startContainer;
  while (block.parentNode !== input) block = block.parentNode;
  if (block.nodeName !== 'P') return block.after(table);
  // Split a paragraph at the saved caret, preserving inline nodes on both sides.
  const rest = block.cloneNode(false);
  range.setEnd(block, block.childNodes.length);
  rest.append(range.extractContents());
  block.after(table);
  if (rest.textContent.trim() || rest.querySelector('img, code, a')) table.after(rest);
  if (!block.textContent.trim() && !block.querySelector('img, code, a')) block.remove();
}

function insertNoteTable(editor, bookmark, grid) {
  const { input, mode, offset } = bookmark;
  input.focus({ preventScroll: true });
  if (mode !== 'sv') {
    const table = noteRichTable(grid, mode);
    placeNoteTable(bookmark, table);
    noteTableFocus(table.rows[0].cells[0], true);
    return;
  }
  const before = input.value.slice(0, offset);
  const after = input.value.slice(offset);
  const prefix = before ? '\n'.repeat(2 - (before.match(/\n{1,2}$/)?.[0].length || 0)) : '';
  const suffix = after ? '\n'.repeat(2 - (after.match(/^\n{1,2}/)?.[0].length || 0)) : '\n';
  const lines = noteMarkdownLines(grid);
  const cell = noteTableOffset(lines, [], { row: 0, column: 0 });
  input.setSelectionRange(offset, offset);
  editor.updateValue(prefix + lines.join('\n') + suffix);
  input.setSelectionRange(offset + prefix.length + cell.start, offset + prefix.length + cell.end);
}

function noteTableCell(element) {
  return (element.nodeType === Node.ELEMENT_NODE ? element : element.parentElement)?.closest('td, th');
}

function noteTableTarget(editor, element) {
  const mode = editor.getCurrentMode();
  const state = editor.vditor;
  const input = state[mode].element;
  if (element === input && mode === 'sv') {
    const source = noteTableSource(editor, input.value, { caret: input.selectionStart });
    if (!source || source.column >= source.columns) return;
    return { mode, input, source, row: source.row, column: source.column, rows: source.raw.length - 1,
      columns: source.columns, index: source.index };
  }
  const cell = element && noteTableCell(element);
  const table = cell?.closest('table');
  const panel = mode === 'sv' ? state.preview.element : input;
  if (!table?.tHead || !panel.contains(table)) return;
  const tables = mode === 'sv' ? panel.querySelectorAll('table') : panel.querySelectorAll('table[data-block]');
  const index = Array.from(tables).indexOf(table);
  if (index < 0) return;
  return { mode, input, table, index, count: tables.length, row: cell.parentElement.rowIndex, column: cell.cellIndex,
    rows: table.rows.length, columns: table.rows[0].cells.length };
}

function canChangeNoteTable({ row, column, rows, columns }, action) {
  const enabled = { up: row > 0, down: row < rows - 1, left: column > 0, right: column < columns - 1,
    deleteRow: row > 0, deleteColumn: columns > 1 };
  return enabled[action] !== false;
}

function changeNoteRichTable(target, action) {
  const { input, table, mode } = target;
  input.focus({ preventScroll: true });
  if (action === 'remove') {
    const paragraph = document.createElement('p');
    paragraph.dataset.block = '0';
    paragraph.append(document.createElement('br'));
    table.replaceWith(paragraph);
    return noteTableFocus(paragraph);
  }
  // Reuse the actual inline nodes. A round trip through textContent would lose links and styling.
  const rows = Array.from(table.rows, row => Array.from(row.cells, cell => Array.from(cell.childNodes)));
  const alignment = Array.from(table.rows[0].cells, cell => cell.getAttribute('align'));
  const position = changeNoteTable({ rows, alignment }, target, action);
  const scroll = table.scrollLeft;
  const updated = noteRichTable({ rows, alignment }, mode);
  table.replaceWith(updated);
  updated.scrollLeft = scroll;
  noteTableFocus(updated.rows[position.row].cells[position.column]);
}

function noteTableReplacement(editor, source, target, action) {
  if (action === 'remove') return { markdown: '', caret: 0 };
  const grid = noteMarkdownGrid(source);
  const position = changeNoteTable(grid, target, action);
  let lines = noteMarkdownLines(grid);
  if (action === 'format') {
    const formatted = editor.vditor.lute.FormatStr('', source.raw.join('\n')).trimEnd().split('\n');
    if (formatted.length === lines.length && grid.rows.every(row => row.length === source.columns)) lines = formatted;
  }
  const text = notePrefixedTable(lines, source.prefixes);
  const markdown = source.crlf ? text.replaceAll('\n', '\r\n') : text;
  const caret = noteTableOffset(lines, source.prefixes, position).start;
  return { markdown, caret };
}

function noteTableCommands({ editor, send, flush, saved, persist, feedback, previewCurrent }) {
  function insert(bookmark, rows, columns) {
    if (editor.getCurrentMode() !== bookmark.mode) return;
    noteTableEdit(editor, flush, () => insertNoteTable(editor, bookmark, noteNewTable(rows, columns)));
  }

  function sourceAction(target, action) {
    const { input, mode, index } = target;
    if (mode === 'sv' && target.table && !previewCurrent()) return feedback('unavailable');
    const value = mode === 'sv' ? input.value : saved();
    const section = target.source || noteTableSource(editor, value, { index, count: target.count });
    if (section?.columns !== target.columns || section.raw.length !== target.rows + 1) return feedback('unavailable');
    if (action === 'copy') return send({ type: 'copyTable', markdown: section.raw.join('\n') + '\n' });
    const { markdown, caret } = noteTableReplacement(editor, section, target, action);
    const { start, end } = section;
    if (markdown !== value.slice(start, end)) {
      if (mode === 'sv') {
        noteTableEdit(editor, flush, () => {
          input.setSelectionRange(start, end);
          editor.updateValue(markdown);
          input.setSelectionRange(start + caret, start + caret);
        });
      } else {
        // Rich modes already display a formatted table. Only update this table in the stored original.
        persist(value.slice(0, start) + markdown + value.slice(end));
      }
    }
    if (action === 'format') feedback('formatted');
  }

  function run(target, action) {
    if (!target || !canChangeNoteTable(target, action) || target.mode !== editor.getCurrentMode()) return;
    if (target.table && !target.table.isConnected) return feedback('unavailable');
    flush();
    if (target.mode === 'sv' || action === 'format') return sourceAction(target, action);
    if (action === 'copy') {
      const lute = editor.vditor.lute;
      const html = target.table.outerHTML;
      const markdown = target.mode === 'ir' ? lute.VditorIRDOM2Md(html) : lute.VditorDOM2Md(html);
      return send({ type: 'copyTable', markdown });
    }
    noteTableEdit(editor, flush, () => changeNoteRichTable(target, action));
  }
  return { insert, run };
}
