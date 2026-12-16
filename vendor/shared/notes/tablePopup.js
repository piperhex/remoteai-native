function positionNotePopup(popup, anchor) {
  const margin = 6;
  const width = Math.min(window.innerWidth, window.visualViewport?.width ?? Infinity);
  const height = Math.min(window.innerHeight, window.visualViewport?.height ?? Infinity);
  popup.style.maxHeight = Math.max(0, height - margin * 2) + 'px';
  const x = Math.min(anchor.left, width - popup.offsetWidth - margin);
  const y = Math.min(anchor.bottom + margin, height - popup.offsetHeight - margin);
  popup.style.left = Math.max(margin, x) + 'px';
  popup.style.top = Math.max(margin, y) + 'px';
}

function noteTablePopup(send) {
  const popup = noteControl(document.body, 'dialog');
  let anchor;
  let trigger;
  const resize = () => { if (popup.open) positionNotePopup(popup, anchor()); };
  const report = () => {
    if (window.ReactNativeWebView) send({ type: 'editorDialog', open: popup.open });
  };
  popup.addEventListener('click', event => {
    if (event.target !== popup) return;
    const box = popup.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) popup.close();
  });
  popup.onclose = () => {
    if (popup.open) return;
    trigger?.setAttribute('aria-expanded', 'false');
    popup.replaceChildren();
    report();
  };
  window.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('resize', resize);
  window.addEventListener('blur', () => { if (popup.open) popup.close(); });
  function open(type, title, getAnchor, button) {
    anchor = getAnchor;
    popup.returnValue = '';
    trigger = button;
    trigger?.setAttribute('aria-expanded', 'true');
    popup.className = 'note-table-popup note-table-' + type;
    if (type === 'resize') popup.classList.add('note-table-picker');
    popup.setAttribute('aria-label', title);
    popup.showModal();
    popup.scrollTop = 0;
    resize();
    report();
  }
  return { popup, open, resize };
}

function noteTableDimensions(parent, labels, target) {
  const fields = noteControl(parent, 'section');
  function number(label, name) {
    const field = noteControl(fields, 'label');
    noteControl(field, 'span', label);
    const input = noteControl(field, 'input');
    input.type = 'number';
    input.name = name;
    input.inputMode = 'numeric';
    input.min = '1';
    input.value = target?.[name] ?? 3;
    input.required = true;
    return input;
  }
  if (target) return { columns: number(labels.columns, 'columns'), rows: number(labels.rows, 'rows') };
  return { rows: number(labels.rows, 'rows'), columns: number(labels.columns, 'columns') };
}

function noteTableGrid({ grid, size, insert, preview, resizing }) {
  const tiles = [];
  const dimensions = (r, c) => resizing ? c + ' × ' + r : r + ' × ' + c;
  let hovered;
  function paint(rows, columns) {
    size.textContent = rows && columns ? dimensions(rows, columns) : '';
    for (const tile of tiles) {
      tile.button.classList.toggle('selected', tile.row <= rows && tile.column <= columns);
    }
  }
  for (let row = 1; row <= (resizing ? 10 : 5); row++) {
    for (let column = 1; column <= (resizing ? 6 : 8); column++) {
      const button = noteControl(grid, 'button');
      button.type = 'button';
      button.tabIndex = -1;
      button.setAttribute('aria-label', dimensions(row, column));
      // Opening via a shortcut can place a tile beneath an unmoved pointer.
      button.onpointermove = event => {
        if (hovered === button || event.pointerType === 'touch') return;
        if (resizing && !matchMedia('(any-hover: hover)').matches) return;
        hovered = button;
        preview(row, column);
      };
      button.onclick = () => insert(row, column);
      tiles.push({ button, row, column });
    }
  }
  grid.onpointerleave = () => { hovered = undefined; preview(); };
  return paint;
}

function previewTableSize(rows, columns, update) {
  let manual;
  let locked = false;
  function preview(row, column) {
    if (locked) return;
    if (row) {
      manual ??= [rows.value, columns.value];
      rows.value = row;
      columns.value = column;
    } else if (manual) {
      [rows.value, columns.value] = manual;
      manual = undefined;
    }
    update(Boolean(row));
  }
  for (const field of [rows, columns]) {
    field.oninput = () => { locked = false; manual = undefined; update(); };
  }
  function lock(row, column) {
    manual = undefined;
    locked = true;
    rows.value = row;
    columns.value = column;
    update();
  }
  return { preview, lock };
}

function noteTableSizeControls({ popup, labels, title, target }) {
  const heading = noteControl(popup, 'h2', title);
  const size = noteControl(heading, 'span');
  const grid = noteControl(popup, 'div');
  grid.className = 'note-table-grid';
  const form = noteControl(popup, 'div');
  const { rows, columns } = noteTableDimensions(form, labels, target);
  const error = noteControl(form, 'aside');
  error.setAttribute('role', 'alert');
  const footer = noteControl(form, 'footer');
  const cancel = noteControl(footer, 'button', labels.cancel);
  cancel.type = 'button';
  cancel.onclick = () => popup.close();
  const confirm = noteControl(footer, 'button');
  return { rows, columns, heading, form, grid, size, confirm, error };
}

function showNoteTablePicker({ panel, settings, button, create, target, losesContent }) {
  const { popup } = panel;
  const labels = settings.tableLabels;
  const title = target ? labels.resize : labels.title;
  const { rows, columns, heading, form, grid, size, confirm, error } =
    noteTableSizeControls({ popup, labels, title, target });
  let warningShown = false;
  function insert(r, c, confirmed = false) {
    if (r === target?.rows && c === target?.columns) return popup.close();
    if (!confirmed && losesContent?.(r, c)) {
      lock(r, c);
      confirm.focus();
      return;
    }
    popup.close('insert');
    create(r, c);
  }
  function update(hovering = false) {
    const r = rows.valueAsNumber;
    const c = columns.valueAsNumber;
    confirm.disabled = !rows.validity.valid || !columns.validity.valid || r * c > settings.tableCellLimit;
    // Showing the warning on hover would move the grid out from under the pointer.
    warningShown = !hovering && !confirm.disabled && Boolean(losesContent?.(r, c));
    confirm.textContent = target ? labels.apply : labels.insert;
    if (warningShown) confirm.textContent = labels.shrink;
    error.textContent = warningShown ? labels.shrinkWarning : '';
    if (confirm.disabled) error.textContent = labels.limit;
    paint(confirm.disabled ? 0 : r, c);
    panel.resize();
  }
  const { preview, lock } = previewTableSize(rows, columns, update);
  const paint = noteTableGrid({ grid, size, insert, preview, resizing: Boolean(target) });
  confirm.onclick = () => insert(rows.valueAsNumber, columns.valueAsNumber, warningShown);
  form.onkeydown = event => {
    if (event.key !== 'Enter' || event.target.tagName !== 'INPUT' || event.isComposing) return;
    event.preventDefault();
    confirm.click();
  };
  update();
  const first = target ? columns : rows;
  if (settings.mobile) heading.tabIndex = -1;
  (settings.mobile ? heading : first).autofocus = true;
  const anchor = button.closest('.vditor-hint')?.parentElement.querySelector('[data-type=more]') ?? button;
  panel.open(target ? 'resize' : 'picker', title, () => anchor.getBoundingClientRect(), button);
  if (!settings.mobile) first.select();
}

const noteTableKeys = { below: 'Ctrl+Enter', up: 'Alt+↑', down: 'Alt+↓', left: 'Alt+←', right: 'Alt+→' };

function showNoteTableMenu({ panel, labels, target, point, run, button }) {
  const { popup } = panel;
  const menu = noteControl(popup, 'div');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', labels.menu);
  const groups = [
    ['above', 'below', 'before', 'after'], ['up', 'down', 'left', 'right'],
    target.row === 0 ? ['deleteColumn'] : ['deleteRow', 'deleteColumn'], ['copy', 'format'], ['remove'],
  ];
  function add(action) {
    const item = noteControl(menu, 'button');
    item.dataset.action = action;
    item.setAttribute('role', 'menuitem');
    item.disabled = !canChangeNoteTable(target, action);
    noteControl(item, 'span', labels[action]);
    if (noteTableKeys[action]) noteControl(item, 'kbd', noteTableKeys[action]);
    item.onclick = () => {
      popup.close(action);
      run(target, action);
    };
  }
  groups.forEach((group, i) => {
    if (i) noteControl(menu, 'hr');
    group.forEach(add);
  });
  menu.onkeydown = event => {
    const items = Array.from(menu.querySelectorAll('button:enabled'));
    const index = items.indexOf(document.activeElement);
    const offsets = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: items.length - 1 };
    if (!(event.key in offsets)) return;
    event.preventDefault();
    items[(offsets[event.key] + items.length) % items.length].focus();
  };
  panel.open('menu', labels.menu, () => button?.getBoundingClientRect() ?? point, button);
}

function bindNoteTableGestures(host, show) {
  let pending;
  let longPress = false;
  function cancel() {
    clearTimeout(pending?.timer);
    pending = undefined;
  }
  document.addEventListener('pointerdown', event => {
    cancel();
    longPress = false;
    if (!event.isPrimary || event.pointerType === 'mouse' || !host.contains(event.target)) return;
    if (!noteTableCell(event.target)) return;
    const timer = setTimeout(() => {
      pending = undefined;
      longPress = true;
      show(event);
    }, 500);
    pending = { timer, x: event.clientX, y: event.clientY };
  }, true);
  host.addEventListener('pointermove', event => {
    if (pending && Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 8) cancel();
  }, true);
  for (const name of ['pointerup', 'pointercancel']) host.addEventListener(name, cancel, true);
  host.addEventListener('contextmenu', event => {
    if (pending) longPress = true;
    cancel();
    show(event);
  }, true);
  // Releasing a held finger can synthesize a click at the very spot now occupied by a menu item.
  document.addEventListener('touchend', event => {
    if (longPress && event.cancelable) event.preventDefault();
  }, { capture: true, passive: false });
  document.addEventListener('click', event => {
    if (!longPress || !event.detail) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}

function noteTableKey(event) {
  if (event.shiftKey && event.key === 'F10' || event.key === 'ContextMenu') return 'menu';
  if (event.shiftKey) return;
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key === 'Enter') return 'below';
  if (!event.altKey || event.ctrlKey || event.metaKey) return;
  return { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[event.key];
}

function bindTableKeys({ host, editor, composing }, menu, run) {
  host.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || composing() || event.keyCode === 229) return;
    const action = noteTableKey(event);
    if (!action) return;
    const input = editor.vditor[editor.getCurrentMode()].element;
    if (event.target !== input) return;
    const target = noteTableTarget(editor, input.tagName === 'TEXTAREA' ? input : window.getSelection().focusNode);
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (action === 'menu') menu(event, target);
    else run(target, action);
  }, true);
}

function bindNoteTables(options) {
  const { host, editor, settings, send, composing } = options;
  const button = host.querySelector('.vditor-toolbar [data-type=table]');
  const labels = settings.tableLabels;
  const panel = noteTablePopup(send);
  const feedback = key => editor.tip(labels[key], 1800);
  const { insert, run } = noteTableCommands({ ...options, feedback });
  button.setAttribute('aria-haspopup', 'dialog');
  function hideTools() {
    for (const menu of host.querySelectorAll('.vditor-toolbar .vditor-hint')) menu.style.display = 'none';
    editor.vditor.wysiwyg.popover.style.display = 'none';
  }
  function picker() {
    if (composing() || document.querySelector('dialog[open]')) return;
    const bookmark = noteTableBookmark(editor);
    panel.popup.addEventListener('close', () => {
      if (panel.popup.returnValue !== 'insert') bookmark.restore?.();
    }, { once: true });
    hideTools();
    showNoteTablePicker({ panel, settings, button, create: (r, c) => insert(bookmark, r, c) });
  }
  button.addEventListener('click', picker);
  if (/iPhone/.test(navigator.userAgent)) button.addEventListener('touchstart', event => {
    event.preventDefault();
    picker();
  });
  function menu(event, target = noteTableTarget(editor, event.target)) {
    if (!target || composing()) return;
    event.preventDefault();
    event.stopPropagation();
    if (panel.popup.open) return;
    hideTools();
    const cell = target.table?.rows[target.row].cells[target.column];
    const rect = (cell ?? event.target).getBoundingClientRect();
    const point = { left: event.clientX ?? rect.left, bottom: event.clientY ?? rect.top };
    showNoteTableMenu({ panel, labels, target, point, run });
  }
  bindNoteTableGestures(host, menu);
  bindNoteSourceCells(editor);
  bindTableKeys(options, menu, run);
  bindNoteTableToolbar({ ...options, panel, hideTools, run, feedback });
  return picker;
}
