// Search the displayed text once per opening. Keep the ranges out of the editable HTML and undo history.
function noteFindText(node) {
  const parent = node.parentElement;
  const code = parent.closest('[data-type=code-block] > pre');
  if (code) {
    // Instant rendering keeps the editable copy in a zero-height inline box even when collapsed.
    if (code.matches('.vditor-ir__node:not(.vditor-ir__node--expand) > .vditor-ir__marker--pre')) return false;
    return code.getClientRects().length && parent.closest('code') && !parent.closest('.vditor-copy');
  }
  return !parent.closest(noteDecorations);
}

function noteCodePrefix(code, range) {
  const before = document.createRange();
  before.selectNodeContents(code);
  before.setEnd(range.startContainer, range.startOffset);
  return before.toString();
}

function noteFindAnchor(selection) {
  if (!selection) return;
  const node = selection.startContainer;
  const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  const code = element?.closest('pre > code');
  const block = code?.closest('[data-type=code-block]');
  // Focusing search can hide the editable code. The visible highlighted copy has different text nodes.
  if (block) return { node: block, offset: noteCodePrefix(code, selection).replaceAll('\u200b', '').length };
  if (node.nodeType !== Node.TEXT_NODE) return;
  return { node, offset: node.data.slice(0, selection.startOffset).replaceAll('\u200b', '').length };
}

// The caret in an empty paragraph sits between elements. Locate the next visible text run
// so both directions of F3 continue from that line, including between two formatted matches.
function noteFindBoundary(parts, selection, end) {
  let left = 0;
  let right = parts.length;
  while (left < right) {
    const middle = (left + right) >>> 1;
    const { node, offset } = parts[middle];
    if (selection.comparePoint(node, offset) < 0) left = middle + 1;
    else right = middle;
  }
  return parts[left]?.start ?? end;
}

function noteFindIndex(input, selection) {
  if (input.tagName === 'TEXTAREA') return { text: input.value, origin: input.selectionStart };
  const anchor = noteFindAnchor(selection);
  const walk = document.createTreeWalker(input, NodeFilter.SHOW_TEXT);
  const parts = [];
  let block;
  let origin;
  let text = '';
  while (walk.nextNode()) {
    const node = walk.currentNode;
    if (!node.length || !noteFindText(node)) continue;
    const section = node.parentElement.closest('li,td,th,pre,p,[data-block]');
    if (section !== block && text) text += '\n';
    block = section;
    if (origin === undefined && anchor?.node.contains(node)) origin = text.length + anchor.offset;
    // Inline code can start with Vditor's zero-width cursor placeholder.
    for (const match of node.data.matchAll(/[^\u200b]+/g)) {
      parts.push({ node, start: text.length, offset: match.index });
      text += match[0];
    }
  }
  function point(offset) {
    let left = 0;
    let right = parts.length;
    while (left + 1 < right) {
      const middle = (left + right) >>> 1;
      if (parts[middle].start <= offset) left = middle;
      else right = middle;
    }
    const part = parts[left];
    return [part.node, part.offset + offset - part.start];
  }
  function range(start, end) {
    const result = document.createRange();
    result.setStart(...point(start));
    const [node, last] = point(end - 1);
    result.setEnd(node, last + 1);
    return result;
  }
  if (origin === undefined && selection && input.contains(selection.startContainer)) {
    origin = noteFindBoundary(parts, selection, text.length);
  }
  return { text, range, origin };
}

// Keep offsets in the original UTF-16 text. Some capitals (e.g. İ) expand when lowercased.
function noteFindFold(text) {
  const folded = text.toLowerCase().replaceAll('ς', 'σ');
  if (folded.length === text.length) return folded;
  return text.replace(/\p{Cased}/gu, char => {
    const lower = char.toLowerCase();
    return lower.length === char.length ? lower.replace('ς', 'σ') : char;
  });
}

function noteFindMatches(index, query, exact) {
  if (!query) return [];
  // Literal matching also accepts very long selections that exceed a browser's RegExp limit.
  const text = exact ? index.text : (index.folded ??= noteFindFold(index.text));
  const term = exact ? query : noteFindFold(query);
  const matches = [];
  for (let hit = text.indexOf(term); hit !== -1; hit = text.indexOf(term, hit + term.length)) matches.push(hit);
  return matches;
}

function noteFindControls({ bar, labels, host }) {
  const trigger = noteReadingButton(bar, labels.find, 'find');
  trigger.className = 'note-find-button';
  labelNoteButton(trigger);
  const panel = document.createElement('dialog');
  panel.id = 'note-find';
  panel.className = 'note-find';
  panel.setAttribute('aria-label', labels.find);
  trigger.setAttribute('aria-controls', panel.id);
  trigger.setAttribute('aria-expanded', 'false');
  host.querySelector('.note-document').before(panel);
  const box = noteControl(panel, 'div');
  const query = noteControl(box, 'input');
  query.type = 'search';
  query.enterKeyHint = 'search';
  query.spellcheck = false;
  query.autocomplete = 'off';
  query.autocapitalize = 'off';
  query.setAttribute('autocorrect', 'off');
  query.setAttribute('aria-label', labels.find);
  query.placeholder = labels.find;
  const exact = noteReadingButton(box, labels.matchCase);
  exact.setAttribute('aria-pressed', 'false');
  noteControl(exact, 'span', 'Aa').setAttribute('aria-hidden', 'true');
  const controls = noteControl(panel, 'section');
  // Some Android WebViews expose only the accessible name of an output. Include the live count in it.
  const label = noteControl(controls, 'span', labels.currentMatch);
  label.id = 'note-match-label';
  label.hidden = true;
  const counter = noteControl(controls, 'output');
  counter.id = 'note-match-count';
  counter.setAttribute('aria-labelledby', label.id + ' ' + counter.id);
  const previous = noteReadingButton(controls, labels.previous, 'previous');
  const next = noteReadingButton(controls, labels.next, 'next');
  previous.setAttribute('aria-keyshortcuts', 'Shift+F3 Control+Shift+g Meta+Shift+g');
  next.setAttribute('aria-keyshortcuts', 'F3 Control+g Meta+g');
  const close = noteReadingButton(controls, labels.close, 'close');
  for (const button of [exact, previous, next, close]) labelNoteButton(button);
  panel.onmousedown = event => { if (event.target.closest('button')) event.preventDefault(); };
  return { trigger, panel, query, counter, exact, previous, next, close };
}

// The textarea does not expose DOM ranges. Measure just the active hit with identical line wrapping.
function noteFindSource(input, start, end) {
  const mirror = noteSourceMirror(input);
  mirror.textContent = input.value.slice(0, start);
  const mark = noteControl(mirror, 'span', input.value.slice(start, end));
  const lineEnd = input.value.indexOf('\n', end);
  mirror.append(input.value.slice(end, lineEnd === -1 ? undefined : lineEnd));
  document.body.append(mirror);
  const boxes = Array.from(mark.getClientRects());
  mirror.remove();
  return boxes;
}

function noteFindOverlay() {
  const overlay = noteControl(document.body, 'div');
  overlay.className = 'note-find-highlight';
  overlay.setAttribute('aria-hidden', 'true');
  function draw(input, boxes, relative) {
    const view = input.getBoundingClientRect();
    Object.assign(overlay.style, { left: view.left + 'px', top: view.top + 'px',
      width: input.clientWidth + 'px', height: input.clientHeight + 'px' });
    const top = relative ? input.scrollTop : view.top;
    const bottom = top + input.clientHeight;
    // Long selections can span thousands of wrapped lines. Paint only the visible fragments.
    const shapes = boxes.filter(box => box.bottom >= top && box.top <= bottom).map(box => {
      const shape = document.createElement('span');
      Object.assign(shape.style, {
        left: box.left - (relative ? input.scrollLeft : view.left) + 'px',
        top: box.top - top + 'px',
        width: box.width + 'px', height: box.height + 'px',
      });
      return shape;
    });
    overlay.replaceChildren(...shapes);
  }
  return { draw, clear: () => overlay.replaceChildren() };
}

function noteFindReveal(input, top, bottom) {
  // Leave context above the keyboard and the reading bar, even if the match technically fits.
  const height = input.clientHeight;
  const room = Math.max(0, height - (bottom - top));
  const margin = Math.min(24, height / 8, room / 2);
  if (top >= margin && bottom <= height - margin) return;
  input.scrollTop += top - Math.min(height / 3, room / 2);
}

function noteFindRevealRich(input, range) {
  // Tables and highlighted code can scroll independently within the document.
  for (const subview of ['code', 'pre', 'table']) {
    const node = range.startContainer.parentElement.closest(subview);
    if (!node || !node.clientWidth) continue;
    const hit = range.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    if (hit.left < box.left || hit.right > box.right) node.scrollLeft += hit.left - box.left - node.clientWidth / 4;
    noteFindReveal(node, hit.top - box.top, hit.bottom - box.top);
  }
  const rect = range.getBoundingClientRect();
  const top = input.getBoundingClientRect().top;
  noteFindReveal(input, rect.top - top, rect.bottom - top);
}

function noteFindDisplay() {
  const overlay = noteFindOverlay();
  let active;
  let redraw;
  function clear() {
    CSS.highlights?.delete('note-matches');
    CSS.highlights?.delete('note-match');
    overlay.clear();
    active = undefined;
    redraw = undefined;
  }
  function display({ input, index, hits, current, length }) {
    clear();
    const start = hits[current];
    if (start === undefined) return;
    const end = start + length;
    if (!index.range) {
      const boxes = noteFindSource(input, start, end);
      noteFindReveal(input, boxes[0].top - input.scrollTop, boxes.at(-1).bottom - input.scrollTop);
      redraw = () => overlay.draw(input, boxes, true);
      redraw();
      active = { start, end };
      return;
    }
    const range = index.range(start, end);
    active = { range };
    noteFindRevealRich(input, range);
    if (CSS.highlights && window.Highlight) {
      // Frequent single-character matches in a long note must not allocate thousands of live DOM ranges.
      const others = new Highlight();
      const radius = 128;
      for (let i = Math.max(0, current - radius); i <= Math.min(hits.length - 1, current + radius); i++) {
        if (i !== current) others.add(index.range(hits[i], hits[i] + length));
      }
      CSS.highlights.set('note-matches', others);
      CSS.highlights.set('note-match', new Highlight(range));
    } else {
      redraw = () => overlay.draw(input, Array.from(range.getClientRects()), false);
      redraw();
    }
  }
  return { display, clear, active: () => active, redraw: () => redraw?.() };
}

// Reopening with F3 continues past the current selection. From a caret, include the word at its position.
function noteFindStart(hits, origin, { selected, step }) {
  if (!step) return selected ? Math.max(0, hits.indexOf(origin)) : 0;
  if (!hits.length) return 0;
  if (step < 0) {
    const before = hits.findLastIndex(hit => hit < origin);
    return before < 0 ? hits.length - 1 : before;
  }
  const after = hits.findIndex(hit => selected ? hit > origin : hit >= origin);
  return Math.max(0, after);
}

function noteFinder(ui) {
  const view = noteFindDisplay();
  let input;
  let index;
  let hits;
  let current;
  function show() {
    if (!ui.panel.open) return;
    const length = ui.query.value.length;
    ui.counter.textContent = length ? (hits.length ? current + 1 : 0) + ' / ' + hits.length : '';
    ui.counter.classList.toggle('note-unmatched', !!length && !hits.length);
    ui.next.disabled = ui.previous.disabled = !hits.length;
    view.display({ input, index, hits, current, length });
  }
  function update(start = {}) {
    if (!ui.panel.open) return;
    hits = noteFindMatches(index, ui.query.value, ui.exact.getAttribute('aria-pressed') === 'true');
    current = noteFindStart(hits, index.origin, start);
    show();
  }
  function move(step) {
    if (!hits?.length) return;
    current = (current + step + hits.length) % hits.length;
    show();
  }
  const resize = new ResizeObserver(show);
  function begin(target, range, start) {
    if (input) end();
    input = target;
    index = noteFindIndex(input, range);
    input.addEventListener('scroll', view.redraw, { passive: true });
    resize.observe(input);
    update(start);
  }
  function end() {
    // Dialog close events are queued. A fast reopen may already have released this search.
    if (!input) return;
    input.removeEventListener('scroll', view.redraw);
    resize.disconnect();
    view.clear();
    index = hits = input = undefined;
  }
  return { update, move, begin, end, active: view.active };
}

function noteFindStep(event) {
  if (event.altKey) return;
  const next = event.key === 'F3' && !event.ctrlKey && !event.metaKey;
  const go = event.ctrlKey !== event.metaKey && (event.code === 'KeyG' || event.key.toLowerCase() === 'g');
  if (next || go) return event.shiftKey ? -1 : 1;
}

function noteFindKeys(ui, finder, close) {
  let composing = false;
  const { query, panel, exact } = ui;
  const inComposition = event => composing || event.isComposing || event.keyCode === 229;
  panel.addEventListener('compositionstart', () => { composing = true; });
  panel.addEventListener('compositionend', () => { composing = false; finder.update(); });
  query.oninput = event => {
    event.stopPropagation();
    if (!inComposition(event)) finder.update();
  };
  panel.onkeydown = event => {
    if (inComposition(event) || event.altKey) return;
    const step = noteFindStep(event);
    if (step) finder.move(step);
    else if (event.key === 'Escape') close(event);
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') query.select();
    else if (event.key === 'Enter' && event.target === query) finder.move(event.shiftKey ? -1 : 1);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  exact.onclick = () => {
    exact.setAttribute('aria-pressed', String(exact.getAttribute('aria-pressed') !== 'true'));
    finder.update();
  };
  ui.previous.onclick = () => finder.move(-1);
  ui.next.onclick = () => finder.move(1);
  ui.close.onclick = close;
}

// The highlighted preview is regenerated on input. Move its match to the plain editable copy first.
function noteEditableMatch(range) {
  const code = range.startContainer.parentElement?.closest(
    '.vditor-ir__preview > code, .vditor-wysiwyg__preview > code');
  if (!code) return range;
  const source = code.closest('[data-type=code-block]')?.querySelector(
    '.vditor-ir__marker--pre > code, .vditor-wysiwyg__pre > code');
  if (!source || !code.contains(range.endContainer)) return;
  const start = noteCodePrefix(code, range).length;
  const match = range.toString();
  source.normalize();
  const text = source.firstChild;
  if (text?.nodeType !== Node.TEXT_NODE || text.data.slice(start, start + match.length) !== match) return;
  revealNoteCode(text);
  const edit = document.createRange();
  edit.setStart(text, start);
  edit.setEnd(text, start + match.length);
  return edit;
}

function noteFindSelect(input, active) {
  input.focus({ preventScroll: true });
  if (!active) return;
  if (!active.range) return input.setSelectionRange(active.start, active.end);
  if (!input.contains(active.range.commonAncestorContainer)) return;
  const range = noteEditableMatch(active.range);
  if (!range) return;
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  noteFindRevealRich(input, range);
}

function bindNoteFind(options) {
  const { host, state, send, mobile } = options;
  const ui = noteFindControls(options);
  const { panel, trigger, query } = ui;
  const finder = noteFinder(ui);
  const input = () => state[state.currentMode].element;
  let opening = false;
  function inform(open) {
    trigger.setAttribute('aria-expanded', String(open));
    if (window.ReactNativeWebView) send({ type: 'editorDialog', open: !!document.querySelector('dialog[open]') });
  }
  function open(step) {
    if (!panel.open) {
      const selection = noteSelectedText(state);
      const selected = !!selection && !/[\r\n]/.test(selection);
      if (selected) query.value = selection;
      const current = window.getSelection();
      const range = (selected || step) && current?.rangeCount ? current.getRangeAt(0).cloneRange() : undefined;
      // Before the first tap WebKit has no caret. Vditor can refocus the editor synchronously
      // during show() to obtain a range. This is still part of opening Find.
      opening = true;
      try { panel.show(); } finally { opening = false; }
      finder.begin(input(), range, { selected, step });
      inform(true);
    }
    query.focus();
    query.select();
  }
  function close(event) {
    const active = finder.active();
    panel.close();
    // A hardware keyboard can continue editing on a phone. Tapping close should dismiss the soft keyboard.
    if (!mobile || event?.key === 'Escape') noteFindSelect(input(), active);
    else trigger.focus({ preventScroll: true });
  }
  function dismiss(event) {
    if (opening || !panel.open) return;
    if (!panel.contains(event.target) && !trigger.contains(event.target)) panel.close();
  }
  panel.onclose = () => {
    if (panel.open) return;
    finder.end();
    inform(false);
  };
  // Ctrl/Cmd+G belongs to inline code in the document. Only the find panel uses it for navigation.
  host.addEventListener('keydown', event => {
    if (event.target !== input() || event.key !== 'F3') return;
    const step = noteFindStep(event);
    if (!step || ignoreNoteShortcut(event, options.composing)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) open(step);
  }, true);
  host.addEventListener('focusin', dismiss);
  host.addEventListener('click', dismiss, true);
  trigger.onclick = () => panel.open ? close() : open();
  noteFindKeys(ui, finder, close);
  return open;
}
