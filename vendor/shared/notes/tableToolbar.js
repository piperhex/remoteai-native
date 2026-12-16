// Keep the toolbar outside Vditor's editable DOM so saving, copying and undo never include controls.
const noteTableIcons = {
  resize: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  alignLeft: 'M3 5h18 M3 12h11 M3 19h18',
  alignCenter: 'M3 5h18 M6.5 12h11 M3 19h18',
  alignRight: 'M3 5h18 M10 12h11 M3 19h18',
  more: 'M12 5v.01 M12 12v.01 M12 19v.01',
  remove: 'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
};

function makeNoteTableToolbar(labels, activate) {
  const bar = noteControl(document.body, 'div');
  bar.hidden = true;
  bar.className = 'note-table-toolbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', labels.menu);
  for (const [action, path] of Object.entries(noteTableIcons)) {
    const button = noteControl(bar, 'button');
    button.type = 'button';
    button.dataset.action = action;
    button.title = labels[action];
    button.setAttribute('aria-label', labels[action]);
    if (action === 'resize' || action === 'more') {
      button.setAttribute('aria-haspopup', action === 'more' ? 'menu' : 'dialog');
      button.setAttribute('aria-expanded', 'false');
    }
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';
    labelNoteButton(button);
    button.onmousedown = event => event.preventDefault();
    button.onclick = () => activate(action, button);
  }
  return bar;
}

function noteResizeWarning(target) {
  let lastRow = 0;
  let lastColumn = 0;
  const rows = target.source ? noteMarkdownGrid(target.source).rows : Array.from(target.table.rows, row => row.cells);
  rows.forEach((row, r) => Array.from(row).forEach((cell, c) => {
    const text = typeof cell === 'string' ? cell : cell.textContent;
    if (!text.replaceAll('\u200b', '').trim() && !cell.querySelector?.('img, input, code, svg')) return;
    lastRow = r + 1;
    lastColumn = Math.max(lastColumn, c + 1);
  }));
  return (rows, columns) => rows < lastRow || columns < lastColumn;
}

function showNoteTableResize({ editor, settings, panel, button, target, run, feedback }) {
  if (target.mode === 'sv') {
    const { input, index, count } = target;
    const source = target.source ?? noteTableSource(editor, input.value, { index, count });
    if (!source || source.columns !== target.columns || source.raw.length !== target.rows + 1) {
      return feedback('unavailable');
    }
    target = { ...target, source };
  }
  showNoteTablePicker({ panel, settings, button, target, losesContent: noteResizeWarning(target),
    create: (rows, columns) => run(target, { type: 'resize', rows, columns }),
  });
}

function noteSelectedTable(editor, previewCell, previewCurrent) {
  const state = editor.vditor;
  const input = state[state.currentMode].element;
  if (state.currentMode !== 'sv') {
    if (document.activeElement !== input) return;
    return noteTableTarget(editor, window.getSelection()?.focusNode);
  }
  if (!previewCurrent()) return;
  if (previewCell?.isConnected) return noteTableTarget(editor, previewCell);
  if (document.activeElement !== input || !input.value.includes('|')) return;
  const tables = state.preview.element.querySelectorAll('table');
  if (!tables.length) return;
  const target = noteTableTarget(editor, input);
  if (!target || target.source.count !== tables.length) return;
  return { ...target, table: tables[target.index], count: tables.length };
}

function positionNoteTableToolbar(bar, target) {
  const { table, column } = target;
  const cell = table.rows[0]?.cells[column];
  if (!cell || !table.getClientRects().length) return false;
  const box = table.getBoundingClientRect();
  const panel = table.closest('.vditor-preview') ?? target.input;
  const viewport = panel.getBoundingClientRect();
  if (box.bottom <= viewport.top || box.top >= viewport.bottom) return false;
  bar.hidden = false;
  const height = bar.offsetHeight;
  const top = Math.max(viewport.top, box.top - height);
  if (box.bottom - top < height || top + height > viewport.bottom) return false;
  bar.style.left = box.left + 'px';
  bar.style.top = top + 'px';
  bar.style.width = box.width + 'px';
  const align = cell.getAttribute('align') || 'left';
  for (const button of bar.children) {
    const value = noteColumnActions[button.dataset.action];
    if (value) button.setAttribute('aria-pressed', String(value === align));
  }
  return true;
}

function keepNoteCell(editor, popup, { input, mode, table }) {
  if (mode === 'sv') return;
  const { restore } = noteTableBookmark(editor);
  popup.addEventListener('close', () => {
    if (popup.returnValue || !table.isConnected || !document.hasFocus()) return;
    input.focus({ preventScroll: true });
    restore();
  }, { once: true });
}

function observeNoteTableSelection({ host, preview, popup, bar, schedule, point }) {
  document.addEventListener('pointerdown', point, true);
  document.addEventListener('selectionchange', schedule);
  host.addEventListener('focusin', schedule);
  host.addEventListener('focusout', schedule);
  host.addEventListener('input', schedule);
  popup.addEventListener('close', schedule);
  window.addEventListener('blur', () => { bar.hidden = true; });
  window.addEventListener('focus', schedule);
  window.addEventListener('resize', schedule);
  host.addEventListener('scroll', schedule, true);
  const resize = new ResizeObserver(schedule);
  resize.observe(host);
  resize.observe(preview);
  new MutationObserver(schedule).observe(preview, { childList: true, subtree: true });
  new MutationObserver(schedule).observe(host, { attributes: true, attributeFilter: ['align'], subtree: true });
}

function bindNoteToolbarKeys(host, bar, restore) {
  host.addEventListener('keydown', event => {
    if (event.key !== 'F10' || !event.altKey || bar.hidden) return;
    event.preventDefault();
    bar.firstElementChild.focus({ preventScroll: true });
  }, true);
  bar.onkeydown = event => {
    if (event.key === 'Escape') return restore();
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const items = Array.from(bar.children);
    const offset = event.key === 'ArrowRight' ? 1 : -1;
    items[(items.indexOf(event.target) + offset + items.length) % items.length].focus();
  };
}

function bindNoteTableToolbar(options) {
  const { editor, host, settings, composing, panel, hideTools, run, previewCurrent } = options;
  const { popup } = panel;
  const labels = settings.tableLabels;
  const preview = editor.vditor.preview.element;
  const bar = makeNoteTableToolbar(labels, activate);
  let target;
  let previewCell;
  let pending;
  function activate(action, button) {
    if (!target || composing() || document.querySelector('dialog[open]')) return;
    hideTools();
    if (action === 'more' || action === 'resize') keepNoteCell(editor, popup, target);
    if (action === 'more') return showNoteTableMenu({ panel, labels, target, button, run });
    if (action === 'resize') return showNoteTableResize({ ...options, button, target });
    run(target, action);
    schedule();
  }
  function update() {
    pending = undefined;
    if (popup.open) return;
    if (!bar.contains(document.activeElement)) target = noteSelectedTable(editor, previewCell, previewCurrent);
    bar.hidden = !document.hasFocus() || !target || !positionNoteTableToolbar(bar, target);
  }
  function schedule() {
    pending ??= requestAnimationFrame(update);
  }
  function point(event) {
    if (bar.contains(event.target) || popup.open || event.target.closest('.note-splitter')) return;
    previewCell = preview.contains(event.target) ? noteTableCell(event.target) : undefined;
    schedule();
  }
  observeNoteTableSelection({ host, preview, popup, bar, schedule, point });
  bindNoteToolbarKeys(host, bar, () => target?.input.focus({ preventScroll: true }));
}
