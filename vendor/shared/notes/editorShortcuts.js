// Runs inside both the sandboxed editor and the offline native WebView.
function noteControl(parent, tag, text) {
  const child = document.createElement(tag);
  if (text) child.textContent = text;
  parent.append(child);
  return child;
}

function noteShortcutMenu({ button, labels, toggle, open }) {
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
    binding.textContent = shortcuts.toggle;
    for (const action of ['bold', 'italic', 'strike', 'table']) {
      const target = button(action);
      const title = labels[action] + ' <' + shortcuts[action] + '>';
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
    rows[action] = noteControl(row, 'kbd');
    row.onclick = () => select(action);
  }
  const controls = noteControl(dialog, 'section');
  function picker(label, items) {
    const select = noteControl(controls, 'select');
    select.setAttribute('aria-label', label);
    for (const value of items) noteControl(select, 'option', value);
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
      ui.rows[name].textContent = draft[name];
      ui.rows[name].parentElement.setAttribute('aria-pressed', String(name === selected));
    }
    ui.group.value = draft[action].slice(0, -2);
    ui.key.value = draft[action].slice(-1);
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

function noteShortcutAction(shortcuts, defaults, value) {
  const actions = Object.keys(defaults);
  const match = actions.find(name => shortcuts[name] === value);
  if (match) return match;
  // Keep Command equivalents until reassigned. Also suppress obsolete built-in Vditor bindings.
  const original = actions.find(name => defaults[name] === value.replace(/^Cmd\+/, 'Ctrl+'));
  if (original) return shortcuts[original] === defaults[original] ? original : 'disabled';
}

function bindNoteShortcuts({ host, settings, toggle, save, send, composing, table }) {
  const { shortcutOptions: options } = settings;
  const labels = { ...window.VditorI18n, ...settings.shortcutLabels };
  const button = action => host.querySelector('.vditor-toolbar [data-type="' + action + '"]');
  let shortcuts = settings.shortcuts;
  const dialog = noteShortcutDialog({ labels, options, send, save: value => {
    shortcuts = value;
    updateTips(shortcuts);
    send({ type: 'shortcuts', shortcuts });
  } });
  const updateTips = noteShortcutMenu({ button, labels, toggle, open: () => dialog.open(shortcuts) });
  updateTips(shortcuts);

  function handleKey(event) {
    if (event.defaultPrevented || composing() || event.isComposing || event.keyCode === 229 ||
      event.getModifierState('AltGraph')) return;
    const code = options.codes[event.code] ?? event.key.toUpperCase();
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
    if (!modifier || document.querySelector('.note-table-popup[open]')) return;
    const action = noteShortcutAction(shortcuts, options.defaults, modifier + '+' + code);
    if (!action) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat || action === 'disabled') return;
    if (action === 'toggle') toggle();
    else if (action === 'table') table();
    else if (action === 'save') save();
    else button(action).dispatchEvent(new CustomEvent(/iPhone/.test(navigator.userAgent) ? 'touchstart' : 'click'));
  }
  window.addEventListener('keydown', handleKey, true);
  return action => {
    if (document.querySelector('dialog[open]')) return;
    if (action === 'table') table();
    else if (action === 'toggle') toggle();
  };
}
