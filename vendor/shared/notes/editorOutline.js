function noteHeadingText(heading) {
  const label = heading.cloneNode(true);
  label.querySelectorAll(noteDecorations).forEach(node => node.remove());
  return label.textContent.replaceAll('\u200b', '').trim();
}

function noteHeadings(root, previous) {
  const entries = [];
  const ancestors = [];
  for (const node of root.querySelectorAll(noteHeadingSelector)) {
    const level = Number(node.tagName[1]);
    const index = entries.length;
    const prior = previous[index];
    const raw = node.textContent;
    const text = prior?.node === node && raw === prior.raw ? prior.text : noteHeadingText(node);
    while (ancestors.at(-1) >= level) ancestors.pop();
    entries.push({ text, level, index, raw, node, depth: ancestors.length });
    if (text) ancestors.push(level);
  }
  return entries;
}

// Resolve a heading in the actual source, even when several sections have the same title.
// Only the parser sees the tagged copy. Fenced examples and front matter never become headings.
function noteSourceHeadings(editor, source) {
  const lines = source.split('\n');
  let offset = 0;
  const tagged = lines.map((line, index) => {
    const start = offset;
    offset += line.length + 1;
    const prefix = /^ {0,3}#{1,6}(?:[ \t]+|$)/.exec(line)?.[0];
    if (prefix) return prefix + ' NoteAt' + (start + prefix.length) + 'End ' + line.slice(prefix.length);
    if (/^ {0,3}(?:```|~~~)/.test(line)) return line;
    if (!line.trim() || !/^ {0,3}(?:=+|-+)[ \t]*$/.test(lines[index + 1])) return line;
    return line + ' NoteAt' + start + 'End';
  });
  const tree = JSON.parse(editor.exportJSON(tagged.join('\n')));
  return (tree.Children ?? []).filter(node => node.Type === 'NodeHeading').map(node => {
    const text = node.Children?.map(child => child.Data || '').join('') ?? '';
    const match = text.match(/NoteAt(\d+)End/);
    return { level: node.HeadingLevel, offset: match && Number(match[1]) };
  });
}

function noteScrollToHeading(viewport, heading) {
  const top = heading.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  viewport.scrollTop += top - Math.min(36, viewport.clientHeight / 8);
}

// Resolve offsets only for explicit navigation. Reuse a single parse while moving around the same text.
function noteSourceNavigation(editor, previewCurrent) {
  const source = editor.vditor.sv.element;
  let markdown;
  let positions;
  return entries => {
    if (!entries.length || !previewCurrent()) return [];
    if (markdown !== source.value) {
      positions = noteSourceHeadings(editor, source.value);
      markdown = source.value;
    }
    if (positions.length !== entries.length) return [];
    return positions;
  };
}

function noteJumpSource({ state, item, mobile, target }) {
  const source = state.sv.element;
  if (target?.level === item.level && Number.isInteger(target.offset)) {
    if (!mobile) source.focus({ preventScroll: true });
    source.setSelectionRange(target.offset, target.offset);
    source.scrollTop = noteSourceTop(source, target.offset) - Math.min(36, source.clientHeight / 8);
  }
  // Vditor normally estimates the preview scroll from the textarea's height. Align the actual heading instead.
  noteScrollToHeading(state.preview.element, item.node);
}

function noteJumpRich(state, item, mobile) {
  const input = state[state.currentMode].element;
  if (!mobile) {
    input.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(item.node);
    range.collapse(false);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }
  noteScrollToHeading(input, item.node);
}

function noteOutlineRow(item, activate) {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'note-outline-row';
  row.style.setProperty('--depth', item.depth);
  row.dataset.level = item.level;
  const marker = noteControl(row, 'span', 'H' + item.level);
  marker.setAttribute('aria-hidden', 'true');
  noteControl(row, 'bdi', item.text);
  row.onclick = () => activate(item.index);
  return row;
}

function noteOutlineKeyboard(list) {
  list.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const row = event.target.closest('button');
    if (!row) return;
    const next = {
      ArrowDown: row.nextElementSibling, ArrowUp: row.previousElementSibling,
      Home: list.firstElementChild, End: list.lastElementChild,
    };
    if (!Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    next[event.key]?.focus();
  });
}

function noteOutlineElements({ bar, labels, send, state }) {
  const trigger = noteReadingButton(bar, labels.outline, 'outline');
  trigger.className = 'note-outline-button';
  noteControl(trigger, 'span', labels.outline);
  const current = noteControl(trigger, 'bdi');
  current.id = 'note-current-section';
  trigger.setAttribute('aria-describedby', current.id);
  const { panel, open } = noteReadingPanel({ name: 'outline', title: labels.outline, trigger, send });
  const dock = document.createElement('nav');
  dock.id = 'note-contents';
  dock.className = 'note-outline-dock';
  dock.setAttribute('aria-label', labels.outline);
  dock.hidden = true;
  const content = state.sv.element.parentElement;
  const row = document.createElement('div');
  row.className = 'note-document';
  content.before(row);
  row.append(dock, content);
  const list = noteControl(panel, 'div');
  list.className = 'note-outline-list';
  list.tabIndex = -1;
  noteOutlineKeyboard(list);
  return { trigger, current, panel, open, row, dock, list };
}

function sameNoteHeadings(items, previous) {
  return items.length === previous.length && items.every((item, index) =>
    item.text === previous[index].text && item.level === previous[index].level);
}

function noteOutlineContents({ list, current, dock, panel }, labels, activate) {
  let active;
  let previous = [];
  function highlight(item, reveal) {
    const text = item?.text ?? '';
    if (current.textContent !== text) current.textContent = text;
    const selected = item?.row;
    if (active !== selected) {
      active?.removeAttribute('aria-current');
      selected?.setAttribute('aria-current', 'location');
      active = selected;
      reveal ||= !dock.hidden;
    }
    if (reveal && active && !list.contains(document.activeElement)) active.scrollIntoView({ block: 'nearest' });
    // Hand off keyboard focus only if the reader is still waiting here for the first preview.
    if (document.activeElement === list && !list.hasAttribute('aria-busy')) focusRow();
  }
  function render(items, opening, pending) {
    // A closed outline only needs the active title. Avoid building buttons for an entire book.
    if (!opening && dock.hidden && !panel.open) return;
    if (pending) {
      list.setAttribute('aria-busy', 'true');
      list.replaceChildren();
      previous = [];
      return;
    }
    list.removeAttribute('aria-busy');
    if (!list.childElementCount || !sameNoteHeadings(items, previous)) {
      for (const item of items) if (item.text) item.row = noteOutlineRow(item, activate);
      list.replaceChildren(...items.map(item => item.row).filter(Boolean));
      if (!list.childElementCount) noteControl(list, 'p', labels.emptyOutline);
    } else items.forEach((item, index) => { item.row = previous[index].row; });
    previous = items;
  }
  function focusRow() {
    (active ?? list.querySelector('button'))?.focus();
  }
  function reveal(keyboard) {
    active?.scrollIntoView({ block: 'nearest' });
    if (!keyboard) return;
    if (list.hasAttribute('aria-busy')) list.focus();
    else focusRow();
  }
  return { render, highlight, reveal };
}

function noteOutlineView(options) {
  const { labels, state, mobile, activate } = options;
  const elements = noteOutlineElements(options);
  const { trigger, panel, open, row, dock, list } = elements;
  const contents = noteOutlineContents(elements, labels, activate);
  let wide = false;
  let pinned = false;
  function describeTarget() {
    trigger.setAttribute('aria-controls', wide ? dock.id : panel.id);
    trigger.setAttribute('aria-haspopup', wide ? 'false' : 'dialog');
    trigger.setAttribute('aria-expanded', String(!dock.hidden || panel.open));
  }
  function layout() {
    wide = !mobile && row.clientWidth >= (state.currentMode === 'sv' ? 1040 : 740);
    if (wide && panel.open) panel.close();
    dock.hidden = !wide || !pinned;
    const target = dock.hidden ? panel : dock;
    if (list.parentElement !== target) target.append(list);
    describeTarget();
  }
  function close() {
    if (panel.open) panel.close();
    else {
      pinned = false;
      layout();
      trigger.focus({ preventScroll: true });
    }
  }
  function toggle(event) {
    if (wide) {
      pinned = !pinned;
      layout();
    } else open();
    if (dock.hidden && !panel.open) return;
    contents.reveal(!event.detail);
  }
  noteReadingHeader(dock, labels.outline, close);
  dock.onkeydown = event => { if (event.key === 'Escape') close(); };
  new ResizeObserver(options.refresh).observe(row);
  layout();
  return { trigger, panel, ...contents, layout, toggle };
}

function noteScrolledHeading(viewport, entries) {
  const bottom = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
  if (bottom <= 1 && viewport.scrollTop > 0) return entries.findLast(item => item.text);
  const edge = viewport.getBoundingClientRect().top + Math.min(64, viewport.clientHeight / 4);
  let left = 0;
  let right = entries.length;
  while (left < right) {
    const middle = (left + right) >>> 1;
    if (entries[middle].node.getBoundingClientRect().top <= edge) left = middle + 1;
    else right = middle;
  }
  return entries[Math.max(0, left - 1)];
}

function noteCaretHeading(view, entries, scrolling) {
  if (scrolling && !view.closest('.note-typewriter')) return;
  const selection = window.getSelection();
  const focus = selection?.focusNode;
  if (document.activeElement !== view || !selection?.rangeCount || !view.contains(focus)) return;
  const rect = selection.getRangeAt(0).getBoundingClientRect();
  const box = view.getBoundingClientRect();
  if (rect.top > box.bottom || rect.bottom < box.top) return;
  // Centering a writing line also fires scroll. Only manual scrolling should follow the top heading.
  const center = (box.top + box.bottom) / 2;
  if (scrolling && Math.abs((rect.top + rect.bottom) / 2 - center) > 2) return;
  return entries.findLast(entry => entry.text && (entry.node.contains(focus) ||
    entry.node.compareDocumentPosition(focus) & Node.DOCUMENT_POSITION_FOLLOWING));
}

function noteOutlineEvents(state, viewport, actions) {
  const { track, sourceCaret, reset, lastJump } = actions;
  const source = state.sv.element;
  // A programmatic jump can dispatch a delayed source scroll after the preview is already aligned.
  source.addEventListener('scroll', event => {
    if (lastJump()?.sourceTop === source.scrollTop) event.stopImmediatePropagation();
  }, true);
  source.addEventListener('click', sourceCaret);
  source.addEventListener('keyup', event => {
    if (/^(Arrow|Home|End|Page)/.test(event.key)) sourceCaret();
  });
  for (const view of [state.ir.element, state.wysiwyg.element, state.preview.element]) {
    view.addEventListener('scroll', () => { if (view === viewport()) track(false); }, { passive: true });
    view.addEventListener('pointerdown', reset);
    view.addEventListener('keydown', reset);
    view.addEventListener('blur', () => { if (view === viewport()) track(false); });
  }
  document.addEventListener('selectionchange', () => {
    if (state.currentMode !== 'sv' && !lastJump() && document.activeElement === viewport()) track(true);
  });
}

function noteSourceSection(source, positions) {
  const offset = source.selectionDirection === 'backward' ? source.selectionStart : source.selectionEnd;
  const end = source.value.indexOf('\n', offset);
  return positions.findLastIndex(position =>
    Number.isInteger(position.offset) && (end < 0 || position.offset <= end));
}

// Request the latest Markdown on explicit navigation without removing the typing delay for normal edits.
function noteOutlinePreview(editor, previewCurrent) {
  const state = editor.vditor;
  const nonemptySource = () => state.currentMode === 'sv' && /\S/.test(state.sv.element.value);
  let waiting = false;
  function request() {
    const options = state.options.preview;
    const delay = options.delay;
    try {
      options.delay = 0;
      editor.renderPreview();
    } finally {
      options.delay = delay;
    }
  }
  function pending(opening) {
    waiting = (opening || waiting) && nonemptySource() && !previewCurrent();
    if (opening && waiting) request();
    return waiting;
  }
  return { pending, nonemptySource };
}

// Coalesce layout changes, but update immediately if the reader opens the outline while typing.
function noteOutlineUpdates(render, preview, reset) {
  let frame;
  let timer;
  function update(opening) {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    render(opening);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => update(false));
  }
  function edited() {
    reset();
    clearTimeout(timer);
    // Vditor clears a whitespace-only preview without calling its parse hook.
    if (!preview.nonemptySource()) timer = setTimeout(refresh, 100);
  }
  return { open: () => update(true), refresh, edited };
}

function bindNoteOutline({ editor, state, bar, labels, send, mobile, previewCurrent }) {
  const positions = noteSourceNavigation(editor, previewCurrent);
  const split = () => state.currentMode === 'sv';
  const viewport = () => split() ? state.preview.element : state[state.currentMode].element;
  let entries = [];
  let jumped;
  const reset = () => { jumped = undefined; };
  const preview = noteOutlinePreview(editor, previewCurrent);
  const { open, refresh, edited } = noteOutlineUpdates(render, preview, reset);
  const ui = noteOutlineView({ bar, labels, send, state, mobile, activate, refresh });
  function activate(index) {
    const item = entries[index];
    if (!item?.node.isConnected) return;
    if (ui.panel.open) ui.panel.close();
    if (split()) noteJumpSource({ state, target: positions(entries)[index], item, mobile });
    else noteJumpRich(state, item, mobile);
    jumped = { index, view: viewport(), top: viewport().scrollTop, sourceTop: state.sv.element.scrollTop };
    ui.highlight(item, true);
  }
  function track(caret) {
    const view = viewport();
    if (!view.clientHeight || notePanelPositions.has(state[state.currentMode].element)) return;
    if (jumped?.view === view && jumped.top === view.scrollTop && !caret) return;
    jumped = undefined;
    const item = noteCaretHeading(view, entries, !caret) || noteScrolledHeading(view, entries);
    // Undo can replace every heading before selectionchange. Never highlight a detached section.
    if (item && !view.contains(item.node)) return refresh();
    ui.highlight(item);
  }
  function render(opening) {
    ui.layout();
    const root = split() ? state.preview.previewElement : viewport();
    const pending = preview.pending(opening);
    entries = pending ? [] : noteHeadings(root, entries);
    ui.render(entries, opening, pending);
    if (jumped?.view === viewport() && jumped.top === viewport().scrollTop) ui.highlight(entries[jumped.index]);
    else track(true);
  }
  ui.trigger.onclick = event => {
    open();
    ui.toggle(event);
  };
  function sourceCaret() {
    jumped = undefined;
    const index = noteSourceSection(state.sv.element, positions(entries));
    if (entries[index]?.text) ui.highlight(entries[index], true);
  }
  noteOutlineEvents(state, viewport, { track, sourceCaret, lastJump: () => jumped, reset });
  refresh();
  return { refresh, edited };
}
