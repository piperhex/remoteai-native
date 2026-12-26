function noteUndoCheckpoint(state) {
  const mode = state.currentMode;
  const input = state[mode].element;
  const content = mode === 'sv' ? input.value : input.innerHTML;
  const last = state.undo[mode].lastText.replace('<wbr>', '');
  if (!state.undo[mode].undoStack.length || content !== last) state.undo.addToUndoStack(state);
}

const pendingNoteCheckpoints = new WeakMap();

function cancelNoteCheckpoint(view) {
  // Commands such as Tab dispatch input and then record their own atomic edit. Do not add
  // another undo step for the highlighted preview that Vditor regenerates afterwards.
  clearTimeout(pendingNoteCheckpoints.get(view));
  pendingNoteCheckpoints.delete(view);
  clearTimeout(view.processTimeoutId);
  clearTimeout(view.afterRenderTimeoutId);
}

// Vditor replaces the editable DOM on undo. Its temporary caret markers can split or merge text
// nodes even within unchanged content. Anchor a text run to the element immediately before it.
function noteElementIndex(node) {
  return Array.prototype.indexOf.call(node.parentNode.children, node);
}

function noteEditPoint(input, node, offset) {
  if (!input.contains(node)) return;
  const name = node.nodeName;
  let after;
  if (node.nodeType === Node.TEXT_NODE) {
    while (node.previousSibling?.nodeType === Node.TEXT_NODE) {
      node = node.previousSibling;
      offset += node.length;
    }
    after = node.previousElementSibling ? noteElementIndex(node.previousElementSibling) : -1;
    node = node.parentNode;
  }
  const path = [];
  while (node !== input) {
    path.push(noteElementIndex(node));
    node = node.parentNode;
  }
  return { name, offset, after, path: path.reverse() };
}

function noteEditTarget(input, { name, offset, after, path }) {
  let node = input;
  for (const index of path) node = node?.children[index];
  if (after !== undefined) {
    node = after < 0 ? node?.firstChild : node?.children[after]?.nextSibling;
    while (node?.nodeType === Node.TEXT_NODE && offset > node.length) {
      offset -= node.length;
      node = node.nextSibling;
    }
  }
  if (node?.nodeName !== name || offset > (node.length ?? node.childNodes.length)) return;
  return [node, offset];
}

function noteEditSelection(input) {
  const scroll = { top: input.scrollTop, left: input.scrollLeft };
  if (input instanceof HTMLTextAreaElement) {
    return { scroll, source: [input.selectionStart, input.selectionEnd, input.selectionDirection] };
  }
  const selection = window.getSelection();
  const anchor = noteEditPoint(input, selection.anchorNode, selection.anchorOffset);
  const focus = noteEditPoint(input, selection.focusNode, selection.focusOffset);
  if (anchor && focus) return { scroll, anchor, focus };
}

function restoreNoteEdit(input, position) {
  if (!position) return;
  if (position.source) input.setSelectionRange(...position.source);
  else {
    const anchor = noteEditTarget(input, position.anchor);
    const focus = noteEditTarget(input, position.focus);
    if (!anchor || !focus) return;
    revealNoteCode(focus[0]);
    window.getSelection().setBaseAndExtent(...anchor, ...focus);
  }
  input.scrollTo(position.scroll);
}

function trackNoteEdits(state, host, current) {
  const positions = new WeakMap();
  // Vditor inserts a caret marker on the first keydown. At a block boundary this can move
  // the anchor into a temporary node or reverse the selection before beforeinput fires.
  let keySelection;
  const clear = () => { keySelection = undefined; };
  host.addEventListener('keydown', event => {
    clear();
    const view = state[state.currentMode];
    if (event.target !== view.element || !event.target.isContentEditable || pendingNoteCheckpoints.has(view)) return;
    if (event.key.length === 1 || event.keyCode === 229 || ['Backspace', 'Delete', 'Enter'].includes(event.key)) {
      keySelection = noteEditSelection(view.element);
    }
  }, true);
  host.addEventListener('keyup', clear, true);
  host.addEventListener('focusout', clear);
  function remember(event) {
    const view = state[state.currentMode];
    if (event.target !== view.element || pendingNoteCheckpoints.has(view) || !current()) return;
    positions.set(current(), keySelection ?? noteEditSelection(view.element));
    clear();
  }
  // IMEs repeatedly select the provisional spelling, sometimes well after the undo delay.
  // Only the selection before the first syllable belongs to the original document.
  host.addEventListener('compositionstart', remember, true);
  host.addEventListener('beforeinput', event => {
    if (!event.isComposing && !event.defaultPrevented) remember(event);
  });
  host.addEventListener('input', event => {
    const view = state[state.currentMode];
    if (event.target !== view.element) return;
    clearTimeout(pendingNoteCheckpoints.get(view));
    const timeout = setTimeout(() => pendingNoteCheckpoints.delete(view), state.options.undoDelay);
    pendingNoteCheckpoints.set(view, timeout);
  });
  return positions;
}

// Vditor routes both the shortcut and the toolbar through the same Undo button. If the user
// presses it before the last keystroke's delayed snapshot, Undo would skip that edit.
function bindNoteUndo(state, host, composing, flush) {
  // The initial snapshot shares Vditor's typing timer. An immediate first edit would replace it.
  cancelNoteCheckpoint(state[state.currentMode]);
  state.undo.addToUndoStack(state);
  const undo = host.querySelector('.vditor-toolbar [data-type=undo]');
  const redo = host.querySelector('.vditor-toolbar [data-type=redo]');
  const current = () => state.undo[state.currentMode].undoStack.at(-1);
  const positions = trackNoteEdits(state, host, current);
  function checkpoint() {
    const view = state[state.currentMode];
    if (!pendingNoteCheckpoints.has(view) || composing()) return;
    cancelNoteCheckpoint(view);
    noteUndoCheckpoint(state);
  }
  // Source mode reports input during undo. Rich modes report it later, so flush while the command is active.
  let previous;
  const event = /iPhone/.test(navigator.userAgent) ? 'touchstart' : 'click';
  undo.addEventListener(event, () => {
    checkpoint();
    previous = current();
  }, true);
  undo.addEventListener(event, () => {
    try {
      flush();
      if (current() !== previous) restoreNoteEdit(state[state.currentMode].element, positions.get(current()));
    } finally { previous = undefined; }
  });
  // A fresh edit must invalidate the old redo branch even before Vditor's typing timer fires.
  redo.addEventListener(event, checkpoint, true);
  redo.addEventListener(event, flush);
  // A system keyboard or browser menu can request history directly without a keydown.
  host.addEventListener('beforeinput', change => {
    if (change.target !== state[state.currentMode].element || !change.cancelable || change.defaultPrevented) return;
    const action = change.inputType === 'historyUndo' ? undo : change.inputType === 'historyRedo' ? redo : null;
    if (!action || change.isComposing || composing()) return;
    change.preventDefault();
    action.dispatchEvent(new CustomEvent(event));
  }, true);
  return () => !!previous;
}

// Keep toolbar actions atomic even when the last keystroke still awaits Vditor's undo snapshot.
function editNoteContent(editor, flush, edit) {
  const state = editor.vditor;
  noteUndoCheckpoint(state);
  edit();
  cancelNoteCheckpoint(state[state.currentMode]);
  state.undo.addToUndoStack(state);
  flush();
}

function noteHighlightTool(tip, click) {
  const icon = '<svg viewBox="0 0 24 24" aria-hidden="true">'
    + '<path d="M7 12 17 2l5 5-10 10-5-5z M8 13l-5 5h6l2-2"/>'
    + '<path d="M3 22h18" stroke="#e8b400" stroke-width="3"/></svg>';
  return { name: 'highlight', tip, tipPosition: 's', icon, click };
}

function labelNoteButton(button) {
  // Android WebView can lose the names of icon-only toggles and menu buttons.
  const label = noteControl(button, 'span', button.getAttribute('aria-label'));
  label.className = 'note-control-label';
}

function noteSourceMark(input) {
  const { value, selectionStart: start, selectionEnd: end } = input;
  const left = value.lastIndexOf('\n', start - 1) + 1;
  const right = value.indexOf('\n', start);
  const line = value.slice(left, right < 0 ? undefined : right);
  for (const match of line.matchAll(/==([^\n]*?)==/g)) {
    const from = left + match.index;
    const to = from + match[0].length;
    if (from > start) break;
    if (value[from - 1] === '\\') continue;
    const whole = start === from && end === to;
    if (!whole && (start < from + 2 || end > to - 2)) continue;
    return { from, to, text: match[1], whole };
  }
}

function noteSourceHighlightEdit(input) {
  const mark = noteSourceMark(input);
  const { selectionStart: start, selectionEnd: end } = input;
  const selected = input.value.slice(start, end);
  if (selected.includes('\n') || selected && !selected.trim()) return;
  if (!mark) {
    const text = selected.trim();
    const from = start + selected.indexOf(text);
    return { from, to: from + text.length, text: '==' + text + '==', at: from + 2, length: text.length };
  }
  if (mark.whole || start === end) {
    const at = mark.whole ? mark.from : start - 2;
    return { ...mark, at, length: mark.whole ? mark.text.length : 0 };
  }
  const wrap = text => text ? '==' + text + '==' : '';
  const before = wrap(input.value.slice(mark.from + 2, start));
  const after = wrap(input.value.slice(end, mark.to - 2));
  return { ...mark, text: before + selected + after, at: mark.from + before.length, length: selected.length };
}

function toggleNoteSourceHighlight(editor, input, flush) {
  const edit = noteSourceHighlightEdit(input);
  if (!edit) return;
  editNoteContent(editor, flush, () => {
    input.setRangeText(edit.text, edit.from, edit.to);
    input.setSelectionRange(edit.at, edit.at + edit.length);
    reflowNoteSourceCell(editor, input);
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
}

function noteHighlightRange(input) {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return;
  const range = selection.getRangeAt(0).cloneRange();
  if (!input.contains(range.commonAncestorContainer)) return;
  const closest = (node, selector) =>
    (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)?.closest(selector);
  const block = 'p, li, td, th, h1, h2, h3, h4, h5, h6';
  if (closest(range.startContainer, block) !== closest(range.endContainer, block)) return;
  if (closest(range.commonAncestorContainer, 'code, [data-type=code-block], .vditor-ir__marker')) return;
  if (!range.collapsed && (!closest(range.commonAncestorContainer, block) || !range.toString().trim())) return;
  return { range, mark: closest(range.commonAncestorContainer, 'mark') };
}

function noteHighlightElement(content, mode) {
  const mark = document.createElement('mark');
  mark.append(content);
  if (mode === 'ir') {
    // Match the parser's editable structure. Only its marker spans are hidden outside the selection.
    const wrapper = document.createElement('span');
    wrapper.className = 'vditor-ir__node';
    wrapper.dataset.type = 'mark';
    mark.dataset.newline = '1';
    const marker = noteControl(wrapper, 'span', '==');
    marker.className = 'vditor-ir__marker';
    wrapper.append(mark, marker.cloneNode(true));
    return { wrapper, mark };
  }
  mark.dataset.marker = '==';
  return { wrapper: mark, mark };
}

function wrapNoteHighlight(range, mode) {
  const empty = range.collapsed;
  if (!empty && range.startContainer === range.endContainer && range.startContainer.nodeType === Node.TEXT_NODE) {
    const text = range.toString();
    range.setStart(range.startContainer, range.startOffset + text.length - text.trimStart().length);
    range.setEnd(range.endContainer, range.endOffset - text.length + text.trimEnd().length);
  }
  const { wrapper, mark } = noteHighlightElement(empty ? '\u200b' : range.extractContents(), mode);
  range.insertNode(wrapper);
  range.selectNodeContents(mark);
  if (empty) range.collapse(false);
}

function unwrapNoteHighlight(range, mark, mode) {
  const wrapper = mark.closest('.vditor-ir__node[data-type=mark]') ?? mark;
  const collapsed = range.collapsed;
  if (!collapsed) {
    const after = document.createRange();
    after.selectNodeContents(mark);
    after.setStart(range.endContainer, range.endOffset);
    const before = document.createRange();
    before.selectNodeContents(mark);
    before.setEnd(range.startContainer, range.startOffset);
    if (after.toString()) wrapper.after(noteHighlightElement(after.extractContents(), mode).wrapper);
    if (before.toString()) wrapper.before(noteHighlightElement(before.extractContents(), mode).wrapper);
  }
  const nodes = Array.from(mark.childNodes);
  wrapper.replaceWith(...nodes);
  if (!nodes.length) return;
  range.setStartBefore(nodes[0]);
  range.setEndAfter(nodes.at(-1));
  if (collapsed) range.collapse(false);
}

function toggleNoteHighlight(editor, flush) {
  const mode = editor.getCurrentMode();
  const input = editor.vditor[mode].element;
  input.focus({ preventScroll: true });
  if (mode === 'sv') return toggleNoteSourceHighlight(editor, input, flush);
  const selection = noteHighlightRange(input);
  if (!selection) return;
  editNoteContent(editor, flush, () => {
    const { range, mark } = selection;
    if (mark) unwrapNoteHighlight(range, mark, mode);
    else wrapNoteHighlight(range, mode);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  });
}

function bindNoteHighlight(editor, host) {
  const button = host.querySelector('.vditor-toolbar [data-type=highlight]');
  labelNoteButton(button);
  function update() {
    const mode = editor.getCurrentMode();
    const input = editor.vditor[mode].element;
    const current = document.activeElement === input &&
      (mode === 'sv' ? noteSourceMark(input) : noteHighlightRange(input)?.mark);
    button.setAttribute('aria-pressed', String(Boolean(current)));
  }
  update();
  document.addEventListener('selectionchange', update);
  host.addEventListener('focusin', update);
  host.addEventListener('focusout', update);
  host.addEventListener('input', update);
}
