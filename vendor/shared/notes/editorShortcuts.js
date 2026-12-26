// Runs inside both the sandboxed editor and the offline native WebView.
function noteControl(parent, tag, text) {
  const child = document.createElement(tag);
  if (text) child.textContent = text;
  parent.append(child);
  return child;
}

function isNoteMove(action) {
  return action === 'moveUp' || action === 'moveDown';
}

function noteShortcutLabel(value, arrows) {
  const key = value.slice(value.lastIndexOf('+') + 1);
  return arrows[key] ? value.replace(key, arrows[key]) : value;
}

function noteShortcutMenu({ button, labels, toggle, open, arrows }) {
  const menu = button('edit-mode').parentElement.querySelector('.vditor-hint');
  menu.classList.add('note-modes');
  function option(text, handler) {
    const item = noteControl(menu, 'button', text);
    item.className = 'note-command';
    item.addEventListener('click', event => {
      event.stopPropagation();
      menu.style.display = 'none';
      handler();
    });
    return item;
  }
  // Use the editor's own localized mode names and platform-specific shortcut hints.
  for (const item of menu.querySelectorAll('button[data-mode]')) {
    const match = item.textContent.match(/^(.+) <(.+)>$/);
    if (!match) continue;
    item.textContent = match[1];
    noteControl(item, 'kbd', match[2]);
  }
  const binding = noteControl(option(labels.toggle, toggle), 'kbd');
  option(labels.title, open);
  return shortcuts => {
    binding.textContent = noteShortcutLabel(shortcuts.toggle, arrows);
    for (const action of ['bold', 'italic', 'strike', 'table']) {
      const target = button(action);
      const title = labels[action] + ' <' + noteShortcutLabel(shortcuts[action], arrows) + '>';
      if (!target.querySelector('svg')) target.textContent = title;
      target.setAttribute('aria-label', title);
      target.setAttribute('aria-keyshortcuts', shortcuts[action].replace('Ctrl', 'Control').replace('Cmd', 'Meta'));
    }
  };
}

function noteShortcutControls({ labels, options, select, assign }) {
  const dialog = noteControl(document.body, 'dialog');
  dialog.className = 'note-shortcuts';
  dialog.setAttribute('aria-label', labels.title);
  noteControl(dialog, 'h2', labels.title);
  noteControl(dialog, 'p', labels.hint);
  const list = noteControl(dialog, 'div');
  const rows = {};
  for (const action of Object.keys(options.defaults)) {
    const row = noteControl(list, 'button');
    row.dataset.action = action;
    const label = noteControl(row, 'span', labels[action]);
    if (action === 'toggle') noteControl(label, 'small', labels.pair);
    if (isNoteMove(action)) noteControl(label, 'small', labels.wysiwyg);
    rows[action] = noteControl(row, 'kbd');
    row.onclick = () => select(action);
  }
  const controls = noteControl(dialog, 'section');
  function picker(label, items) {
    const select = noteControl(controls, 'select');
    select.setAttribute('aria-label', label);
    for (const value of items) noteControl(select, 'option', options.arrows[value] ?? value).value = value;
    select.onchange = () => assign(group.value, key.value);
    return select;
  }
  const group = picker(labels.modifiers, options.modifiers);
  const key = picker(labels.key, options.keys);
  const error = noteControl(dialog, 'aside');
  error.setAttribute('role', 'alert');
  const footer = noteControl(dialog, 'footer');
  const reset = noteControl(footer, 'button', labels.reset);
  const cancel = noteControl(footer, 'button', labels.cancel);
  const apply = noteControl(footer, 'button', labels.apply);
  cancel.onclick = () => dialog.close();
  return { dialog, rows, group, key, error, apply, reset };
}

function noteShortcutDialog({ labels, options, send, save }) {
  const { defaults, keys, modifiers, reserved } = options;
  const actions = Object.keys(defaults);
  const ui = noteShortcutControls({ labels, options, select, assign });
  let draft;
  let selected;
  function select(action) {
    selected = action;
    for (const name of actions) {
      ui.rows[name].textContent = noteShortcutLabel(draft[name], options.arrows);
      ui.rows[name].parentElement.setAttribute('aria-pressed', String(name === selected));
    }
    const separator = draft[action].lastIndexOf('+');
    ui.group.value = draft[action].slice(0, separator);
    ui.key.value = draft[action].slice(separator + 1);
    ui.error.textContent = '';
    ui.apply.disabled = false;
  }
  function assign(modifier, code) {
    const value = modifier + '+' + code;
    if (!modifiers.includes(modifier) || !keys.includes(code)) {
      ui.error.textContent = labels.invalid;
    } else if (reserved.includes(value) || actions.some(name => name !== selected && draft[name] === value)) {
      ui.group.value = modifier;
      ui.key.value = code;
      ui.error.textContent = labels.conflict;
    } else {
      draft[selected] = value;
      select(selected);
      return;
    }
    ui.apply.disabled = true;
    ui.error.scrollIntoView({ block: 'nearest' });
  }
  function open(shortcuts) {
    draft = { ...shortcuts };
    select('toggle');
    ui.dialog.showModal();
    ui.dialog.scrollTop = 0;
    if (window.ReactNativeWebView) send({ type: 'editorDialog', open: true });
  }
  ui.dialog.onclose = () => {
    if (window.ReactNativeWebView) send({ type: 'editorDialog', open: false });
  };
  ui.reset.onclick = () => { draft = { ...defaults }; select(selected); };
  ui.apply.onclick = () => { save(draft); ui.dialog.close(); };
  return { open, assign, visible: () => ui.dialog.open };
}

function noteShortcutAction(shortcuts, defaults, value, wysiwyg) {
  const actions = Object.keys(defaults);
  const match = actions.find(name => shortcuts[name] === value);
  if (match) return match;
  if (wysiwyg && /^(Ctrl|Cmd)\+Shift\+[UD]$/.test(value)) return 'disabled';
  // Keep Command equivalents until reassigned. Also suppress obsolete built-in Vditor bindings.
  const original = actions.find(name => defaults[name] === value.replace(/^Cmd\+/, 'Ctrl+'));
  if (original && (!isNoteMove(original) || wysiwyg)) {
    return shortcuts[original] === defaults[original] ? original : 'disabled';
  }
}

function moveNoteBlock(editor, flush, up) {
  // The popover may still point to the previous block during rapid keyboard navigation.
  const input = editor.vditor.wysiwyg.element;
  const selection = window.getSelection();
  if (!selection?.rangeCount) return;
  const node = selection.getRangeAt(0).commonAncestorContainer;
  const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  const block = element?.closest('li, [contenteditable=true] > [data-block]');
  if (!block || !input.contains(block)) return;
  const neighbor = up ? block.previousElementSibling : block.nextElementSibling;
  if (!neighbor) return;
  // Move the sibling so the active block stays attached with its caret and formatting intact.
  editNoteContent(editor, flush, () => {
    if (up) block.after(neighbor);
    else block.before(neighbor);
  });
  block.scrollIntoView({ block: 'nearest' });
}

function ignoreNoteShortcut(event, composing) {
  return event.defaultPrevented || composing() || event.isComposing || event.keyCode === 229 ||
    event.getModifierState('AltGraph');
}

function noteDefaultShortcut(event, code, state) {
  if (event.altKey || event.ctrlKey === event.metaKey) return;
  if (code === 'F' && !event.shiftKey) return 'find';
  if (event.target !== state[state.currentMode].element) return;
  // Use the same history as the toolbar, including Command on iPhone. Y and Z swap on QWERTZ.
  const letter = /^[a-z]$/i.test(event.key) ? event.key.toUpperCase() : code;
  if (letter === 'Z') return event.shiftKey ? 'redo' : 'undo';
  if (letter === 'Y' && !event.shiftKey) return 'redo';
}

function bindNoteShortcuts({ editor, host, settings, toggle, save, send, composing, table, find, flush }) {
  const { shortcutOptions: options } = settings;
  const labels = { ...window.VditorI18n, ...settings.shortcutLabels };
  const button = action => host.querySelector('.vditor-toolbar [data-type="' + action + '"]');
  let shortcuts = settings.shortcuts;
  const dialog = noteShortcutDialog({ labels, options, send, save: value => {
    shortcuts = value;
    updateTips(shortcuts);
    send({ type: 'shortcuts', shortcuts });
  } });
  const updateTips = noteShortcutMenu({
    button, labels, toggle, arrows: options.arrows, open: () => dialog.open(shortcuts),
  });
  updateTips(shortcuts);

  function handleKey(event) {
    if (ignoreNoteShortcut(event, composing)) return;
    const code = options.codes[event.code] ?? options.codes[event.key] ?? event.key.toUpperCase();
    if (!options.keys.includes(code)) return;
    const modifier = [event.ctrlKey && 'Ctrl', event.metaKey && 'Cmd', event.altKey && 'Alt',
      event.shiftKey && 'Shift'].filter(Boolean).join('+');
    if (dialog.visible()) {
      if (event.target.tagName === 'SELECT' && !modifier) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) dialog.assign(modifier, code);
      return;
    }
    if (!modifier || document.querySelector('dialog[open]')) return;
    const wysiwyg = event.target === editor.vditor.wysiwyg.element;
    const value = modifier + '+' + code;
    const action = noteShortcutAction(shortcuts, options.defaults, value, wysiwyg)
      ?? noteDefaultShortcut(event, code, editor.vditor);
    if (!action || (isNoteMove(action) && !wysiwyg)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (isNoteMove(action)) return moveNoteBlock(editor, flush, action === 'moveUp');
    if (action === 'disabled' || (event.repeat && action !== 'undo' && action !== 'redo')) return;
    if (action === 'toggle') toggle();
    else if (action === 'find') find();
    else if (action === 'table') table();
    else if (action === 'save') save();
    else button(action).dispatchEvent(new CustomEvent(/iPhone/.test(navigator.userAgent) ? 'touchstart' : 'click'));
  }
  window.addEventListener('keydown', handleKey, true);
  return action => {
    if (document.querySelector('dialog[open]')) return;
    if (action === 'table') table();
    else if (action === 'find') find();
    else if (action === 'toggle') toggle();
  };
}
