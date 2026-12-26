function noteWritingToggle(panel, label, hint, key) {
  const toggle = noteControl(panel, 'button');
  toggle.type = 'button';
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-label', label);
  toggle.setAttribute('aria-keyshortcuts', key);
  const description = noteControl(toggle, 'span');
  noteControl(description, 'strong', label);
  noteControl(description, 'small', hint);
  noteControl(toggle, 'kbd', key).setAttribute('aria-hidden', 'true');
  return toggle;
}

function bindNoteWritingKeys({ panel, state, composing }) {
  const switches = new Map();
  for (const control of panel.querySelectorAll('[role=switch]')) {
    switches.set(control.getAttribute('aria-keyshortcuts'), control);
  }
  function shortcut(event) {
    const control = switches.get(event.key);
    if (!control || state.currentMode === 'sv') return;
    if (event.target !== state[state.currentMode].element && !panel.contains(event.target)) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (ignoreNoteShortcut(event, composing)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) control.click();
  }
  for (const target of [state.ir.element, state.wysiwyg.element, panel]) {
    target.addEventListener('keydown', shortcut, true);
  }
}

function noteWritingRange(state) {
  if (state.currentMode === 'sv') return;
  const input = state[state.currentMode].element;
  const selection = window.getSelection();
  if (document.activeElement !== input || !selection?.rangeCount || !selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  let block = range.startContainer;
  if (!input.contains(block)) return;
  if (block === input) block = input.childNodes[range.startOffset] ?? input.lastChild;
  while (block && block.parentNode !== input) block = block.parentNode;
  if (block?.nodeType === Node.ELEMENT_NODE) return { block, input, range };
}

function noteCenterLine(host, { block, input, range }) {
  const line = range.getClientRects()[0] ?? block.getBoundingClientRect();
  const viewport = input.getBoundingClientRect();
  const space = parseFloat(host.style.getPropertyValue('--note-writing-space')) || 0;
  const middle = line.top - viewport.top + input.scrollTop - space + line.height / 2;
  // Scrolling alone cannot center the first few lines. Release the extra space as the note grows.
  const top = Math.round(middle - input.parentElement.clientHeight / 2);
  const needed = Math.max(0, -top);
  if (needed !== space) {
    if (needed) host.style.setProperty('--note-writing-space', needed + 'px');
    else host.style.removeProperty('--note-writing-space');
  }
  const scroll = Math.max(0, top);
  if (Math.abs(input.scrollTop - scroll) > 1) input.scrollTop = scroll;
}

// Follow the keyboard as it opens or closes, unless the writer scrolled away to read.
function noteWritingViewport(host, schedule) {
  let centered;
  new ResizeObserver(() => {
    if (!centered) return;
    const { input, top } = centered;
    const limit = input.scrollHeight - input.clientHeight;
    if (Math.abs(input.scrollTop - Math.min(top, limit)) <= 1) schedule(true);
  }).observe(host.querySelector('.note-document'));
  return (active, move) => {
    if (active?.input !== centered?.input || active?.block !== centered?.block) centered = undefined;
    if (!move || !active) return;
    noteCenterLine(host, active);
    centered = { input: active.input, block: active.block, top: active.input.scrollTop };
  };
}

// A style outside the editable tree keeps the current paragraph out of Vditor's change history.
function noteWritingEffects({ state, host, writing, composing }) {
  const style = noteControl(document.head, 'style');
  const viewport = noteWritingViewport(host, schedule);
  let frame;
  let mode;
  let center = false;
  function render() {
    frame = undefined;
    const active = noteWritingRange(state);
    const focus = active && writing.focus && !composing();
    const block = focus ? Array.prototype.indexOf.call(active.input.children, active.block) + 1 : 0;
    const selector = '#editor .vditor-reset[contenteditable]:focus > :not(:nth-child(' + block + ')):not(:hover)';
    const rule = block ? selector + ' { opacity: .48; }' : '';
    if (style.textContent !== rule) style.textContent = rule;
    viewport(writing.typewriter && !composing() && active, center);
    center = false;
  }
  function schedule(move) {
    if (!writing.focus && !writing.typewriter && !style.textContent) return;
    center ||= move;
    if (!frame) frame = requestAnimationFrame(render);
  }
  document.addEventListener('selectionchange', () => schedule(false));
  host.addEventListener('focusin', () => schedule(false));
  host.addEventListener('focusout', () => schedule(false));
  host.addEventListener('input', () => schedule(!composing()));
  host.addEventListener('compositionend', () => schedule(true));
  host.addEventListener('keyup', event => {
    // Enter in a list or code block can be handled entirely by the editor.
    if (!event.isComposing && /^(Enter|Arrow(Up|Down|Left|Right)|Home|End)$/.test(event.key)) schedule(true);
  });
  return move => {
    if (mode !== state.currentMode || !writing.typewriter) host.style.removeProperty('--note-writing-space');
    mode = state.currentMode;
    host.classList.toggle('note-typewriter', writing.typewriter);
    schedule(move);
  };
}

function bindNoteWriting({ state, host, bar, labels, send, writing, composing }) {
  const trigger = noteReadingButton(bar, labels.writingModes, 'writing');
  trigger.className = 'note-writing-button';
  labelNoteButton(trigger);
  const { panel, open } = noteReadingPanel({ name: 'writing', title: labels.writingModes, trigger, send, state });
  const effects = noteWritingEffects({ state, host, writing, composing });
  const focus = noteWritingToggle(panel, labels.focus, labels.focusHint, 'F8');
  const typewriter = noteWritingToggle(panel, labels.typewriter, labels.typewriterHint, 'F9');
  function refresh(center = false) {
    trigger.hidden = state.currentMode === 'sv';
    trigger.classList.toggle('note-selected', writing.focus || writing.typewriter);
    focus.setAttribute('aria-checked', String(writing.focus));
    typewriter.setAttribute('aria-checked', String(writing.typewriter));
    effects(center);
  }
  function toggle(key) {
    writing[key] = !writing[key];
    send({ type: 'writing', writing: { ...writing } });
    refresh(key === 'typewriter' && writing.typewriter);
  }
  bindNoteWritingKeys({ panel, state, composing });
  trigger.onclick = open;
  focus.onclick = () => toggle('focus');
  typewriter.onclick = () => toggle('typewriter');
  panel.addEventListener('close', () => effects(true));
  refresh();
  return { refresh };
}
