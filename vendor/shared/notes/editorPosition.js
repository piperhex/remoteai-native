const noteHeadingSelector = ':scope > :is(h1, h2, h3, h4, h5, h6)';
const noteDecorations = [
  '.vditor-ir__marker:not(.vditor-ir__marker--pre)', '.vditor-ir__preview', '.vditor-wysiwyg__preview',
  '[data-type=code-block-open-marker]', '[data-type=code-block-close-marker]', '.vditor-copy',
  '[data-type=toc-block]', '[contenteditable=false]', 'wbr',
].join(',');

function noteScrollRatio(viewport) {
  const room = viewport.scrollHeight - viewport.clientHeight;
  return room > 0 ? viewport.scrollTop / room : 0;
}

// Measuring a textarea by newline count alone loses the position as soon as a line wraps.
function noteSourceMirror(source) {
  const style = getComputedStyle(source);
  const mirror = document.createElement('div');
  for (const name of ['font', 'lineHeight', 'letterSpacing', 'tabSize', 'whiteSpace', 'wordBreak',
    'overflowWrap', 'padding', 'textIndent', 'direction']) mirror.style[name] = style[name];
  Object.assign(mirror.style, {
    position: 'fixed', top: '0', left: '0', visibility: 'hidden', pointerEvents: 'none',
    boxSizing: 'border-box', width: source.clientWidth + 'px',
  });
  return mirror;
}

function noteSourceTop(source, offset) {
  const mirror = noteSourceMirror(source);
  mirror.textContent = source.value.slice(0, offset);
  const marker = noteControl(mirror, 'span', '\u200b');
  document.body.append(mirror);
  const top = marker.offsetTop;
  mirror.remove();
  return top;
}

// Once a rendered link ends, skip its destination and title. Matching the next word inside
// an address would move the caret into the URL on a mode change. Keep indices in the unchanged source.
function noteLinkEnd(markdown, offset, image) {
  if (image) {
    const label = markdown.indexOf('![', offset);
    if (label < 0) return offset;
    const end = noteDelimiterEnd(markdown, label + 1);
    if (!end) return offset;
    offset = end - 1;
  }
  const suffix = /[*_~=` \t]*\](?=\(|\[)/y;
  suffix.lastIndex = offset;
  if (!suffix.test(markdown)) return offset;
  return noteDelimiterEnd(markdown, suffix.lastIndex) ?? offset;
}

function noteDelimiterEnd(markdown, start) {
  const opening = markdown[start];
  const closing = { '(': ')', '[': ']' }[opening] ?? opening;
  let depth = 1;
  for (let i = start + 1; i < markdown.length; i++) {
    const char = markdown[i];
    if (char === '\\') i++;
    else if (char === closing) {
      if (--depth === 0) return i + 1;
    } else if (char === opening) depth++;
    else if (opening === '(' && /['"]/.test(char) && /\s/.test(markdown[i - 1])) {
      const titleEnd = noteDelimiterEnd(markdown, i);
      if (titleEnd) i = titleEnd - 1;
    }
  }
}

function noteTextOffset(markdown, from, text, parent) {
  const start = markdown.indexOf(text, from);
  if (start < 0 || !parent.closest('pre > code')) return start;
  // A code block whose first line is "js" must not match the language identifier in its fence.
  const line = markdown.lastIndexOf('\n', start - 1) + 1;
  if (line < from || !/^[ \t>]*(?:`{3,}|~{3,})/.test(markdown.slice(line, start))) return start;
  return markdown.indexOf(text, start + 1);
}

// Instant rendering exposes syntax while editing. Only accept a marker inside the gap
// between its two neighboring text runs. Visible text wins at a shared boundary.
function noteMarkerRuns(markdown, runs, markers) {
  const result = [];
  let from = 0;
  for (const { node, index } of markers) {
    from = Math.max(from, runs[index - 1]?.end ?? 0);
    const limit = runs[index]?.start ?? markdown.length;
    const at = markdown.slice(from, limit).indexOf(node.data);
    if (at === -1) continue;
    const start = from + at;
    from = start + node.length;
    result.push({ node, start, end: from, padding: 0 });
  }
  return result;
}

// Match actual text runs in order, ignoring syntax markers and duplicate rendered code.
// This also disambiguates identical paragraphs without inserting a bookmark into the user's text.
function noteTextRuns(root, markdown) {
  const runs = [];
  const markers = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: node => node.nodeType === Node.TEXT_NODE || node.nodeName === 'IMG'
      ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
  });
  let from = 0;
  let link;
  while (walk.nextNode()) {
    const node = walk.currentNode;
    const image = node.nodeName === 'IMG';
    if (node.parentElement.closest(noteDecorations)) {
      if (node.length && node.parentElement.matches('.vditor-ir__marker:not([data-type=code-block-info])')) {
        markers.push({ node, index: runs.length });
      }
      continue;
    }
    if (link && !link.contains(node)) {
      from = noteLinkEnd(markdown, from);
      link = undefined;
    }
    if (image) {
      from = noteLinkEnd(markdown, from, true);
      continue;
    }
    const text = node.data.replace(/^\u200b+/, '');
    if (!text.trim()) continue;
    const start = noteTextOffset(markdown, from, text, node.parentElement);
    if (start < 0) continue;
    link = node.parentElement.closest('a, [data-type=a], [data-type=link-ref]');
    from = start + text.length;
    runs.push({ node, start, end: from, padding: node.length - text.length });
  }
  return { runs, markers: noteMarkerRuns(markdown, runs, markers) };
}

function noteMarkdownPoint({ runs, markers }, node, offset, end) {
  if (node.nodeType === Node.TEXT_NODE) {
    const match = runs.find(run => run.node === node) ?? markers.find(run => run.node === node);
    if (match) return match.start + Math.max(0, offset - match.padding);
    // Vditor inserts and removes a bookmark for undo. It can leave the selection on an empty sibling.
    if (node.length) return;
  }
  const range = document.createRange();
  range.setStart(node, offset);
  // A caret at the end of a heading is often an element boundary, after its last text node.
  if (offset > 0 || end) {
    const before = runs.findLast(run => range.comparePoint(run.node, run.node.length) <= 0);
    if (before) return before.end;
  }
  return runs.find(run => range.comparePoint(run.node, 0) >= 0)?.start ?? runs.at(-1)?.end;
}

function noteRichPoint({ runs, markers }, offset, end) {
  const contains = run => offset >= run.start && offset <= run.end;
  const hit = runs.find(contains) ?? markers.find(contains);
  if (hit) return [hit.node, offset - hit.start + hit.padding];
  const next = runs.find(run => run.start > offset);
  const last = runs.findLast(run => run.end < offset);
  if (!next || last && (end || offset - last.end < next.start - offset)) return [last.node, last.node.length];
  return [next.node, next.padding];
}

function notePositionSnapshot(state) {
  const mode = state.currentMode;
  const input = state[mode].element;
  const ratio = noteScrollRatio(input);
  if (mode === 'sv') {
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const backwards = input.selectionDirection === 'backward';
    const top = noteSourceTop(input, backwards ? start : end);
    const visible = top >= input.scrollTop && top < input.scrollTop + input.clientHeight;
    return { mode, ratio, visible, markdown: input.value, selection: { start, end, backwards } };
  }
  const current = window.getSelection();
  if (!current?.rangeCount || !input.contains(current.focusNode)) return { mode, ratio };
  const range = current.getRangeAt(0);
  const caret = range.getBoundingClientRect();
  const box = input.getBoundingClientRect();
  const visible = caret.bottom >= box.top && caret.top <= box.bottom;
  return { mode, ratio, input, visible, range: range.cloneRange(),
    backwards: current.focusNode === range.startContainer && current.focusOffset === range.startOffset };
}

// A blank paragraph added beside a fence has no text run to map back to Markdown.
function noteEmptyEdge({ input, range }, length) {
  const block = range.startContainer;
  if (!range.collapsed || block.nodeName !== 'P' || block.textContent) return;
  if (block === input.firstElementChild) return { start: 0, end: 0 };
  if (block === input.lastElementChild) return { start: length, end: length };
}

function noteSavedOffsets(saved, markdown) {
  if (saved.selection) return saved.selection;
  if (!saved.range || !saved.input.contains(saved.range.commonAncestorContainer)) return;
  const edge = noteEmptyEdge(saved, markdown.length);
  if (edge) return edge;
  const range = saved.range;
  const positions = noteTextRuns(saved.input, markdown);
  const start = noteMarkdownPoint(positions, range.startContainer, range.startOffset);
  const end = range.collapsed ? start : noteMarkdownPoint(positions, range.endContainer, range.endOffset, true);
  if (start === undefined || end === undefined) return;
  return { start, end, backwards: saved.backwards };
}

function revealNoteCode(node) {
  const block = node.parentElement?.closest('[data-type=code-block]');
  if (!block) return;
  if (block.classList.contains('vditor-ir__node')) block.classList.add('vditor-ir__node--expand');
  const source = block.querySelector('.vditor-wysiwyg__pre');
  if (source) source.style.display = 'block';
}

// A caret outside a fence needs a real place to type. A selection on the editor root can
// otherwise insert into the language marker or a generated preview and lose the next edit.
function noteCodeBoundary(input, runs, offset, length) {
  const first = input.firstElementChild;
  const last = input.lastElementChild;
  const before = first?.matches('[data-type=code-block]') && offset < (runs[0]?.start ?? 1);
  const after = last?.matches('[data-type=code-block]') && offset > (runs.at(-1)?.end ?? length - 1);
  if (!before && !after) return;
  const paragraph = document.createElement('p');
  paragraph.dataset.block = '0';
  paragraph.append(document.createElement('br'));
  if (before) first.before(paragraph);
  else last.after(paragraph);
  return [paragraph, 0];
}

function notePositionRich(input, offsets, markdown) {
  const positions = noteTextRuns(input, markdown);
  const { runs } = positions;
  const collapsed = offsets.start === offsets.end;
  const boundary = collapsed && noteCodeBoundary(input, runs, offsets.start, markdown.length);
  if (!boundary && !runs.length) return;
  const start = boundary || noteRichPoint(positions, offsets.start, false);
  const end = collapsed ? start : noteRichPoint(positions, offsets.end, true);
  const [anchor, focus] = offsets.backwards ? [end, start] : [start, end];
  revealNoteCode(focus[0]);
  const selection = window.getSelection();
  selection.setBaseAndExtent(...anchor, ...focus);
  const range = selection.getRangeAt(0).cloneRange();
  range.collapse(offsets.backwards);
  const rect = range.getClientRects()[0];
  if (rect) return rect.top - input.getBoundingClientRect().top + input.scrollTop;
}

function notePositionSource(input, offsets) {
  const { start, end, backwards } = offsets;
  input.setSelectionRange(start, end, backwards ? 'backward' : 'forward');
  return noteSourceTop(input, backwards ? start : end);
}

function noteRestorePosition(editor, saved) {
  const state = editor.vditor;
  const mode = state.currentMode;
  const input = state[mode].element;
  const markdown = saved.markdown ?? (mode === 'sv' ? input.value : editor.getValue());
  const offsets = noteSavedOffsets(saved, markdown);
  let top;
  if (offsets && document.activeElement === input) {
    top = mode === 'sv' ? notePositionSource(input, offsets) : notePositionRich(input, offsets, markdown);
  }
  let scroll = saved.ratio * (input.scrollHeight - input.clientHeight);
  if (saved.visible !== false && top !== undefined && (top < scroll || top > scroll + input.clientHeight - 28)) {
    scroll = top - input.clientHeight / 3;
  }
  input.scrollTop = scroll;
}

function noteSourceEdge(event, input) {
  if ((!event.ctrlKey && !event.metaKey) || event.isComposing || event.shiftKey) return;
  if (event.key === 'Home' && input.selectionStart === 0) return 'start';
  if (event.key === 'End' && input.selectionEnd === input.textLength) return 'end';
}

// Textareas keep the same pixel offset when wrapping changes. Preserve reading progress
// across window and outline resizes, but let the split divider manage a drag itself.
function bindNoteSourceResize(state, host) {
  const input = state.sv.element;
  let width = 0;
  let progress = 0;
  function record() {
    if (width && width === input.clientWidth) progress = noteScrollRatio(input);
  }
  new ResizeObserver(() => {
    const next = input.clientWidth;
    const dragging = host.querySelector('.note-splitter[data-dragging]');
    if (next && width && next !== width && !dragging) {
      input.scrollTop = progress * (input.scrollHeight - input.clientHeight);
    }
    width = next;
    record();
  }).observe(input);
  input.addEventListener('scroll', record, { passive: true });
  input.addEventListener('input', record);
  // Home or End can be followed by a resize before the browser delivers the scroll event.
  input.addEventListener('keyup', event => {
    const edge = noteSourceEdge(event, input);
    if (!edge) return;
    for (const view of [input, state.preview.element]) view.scrollTop = edge === 'start' ? 0 : view.scrollHeight;
    record();
  });
}

function bindNotePosition(editor, host) {
  const state = editor.vditor;
  bindNoteSourceResize(state, host);
  let saved;
  let pending;
  function remember(target) {
    if (target && target !== state.currentMode) saved = notePositionSnapshot(state);
  }
  const choose = event => remember(event.target.closest('button[data-mode]')?.dataset.mode);
  host.addEventListener('click', choose, true);
  if (/iPhone/.test(navigator.userAgent)) host.addEventListener('touchstart', choose, true);
  host.addEventListener('keydown', event => {
    if ((!event.ctrlKey && !event.metaKey) || !event.altKey || event.shiftKey || event.isComposing) return;
    remember({ Digit7: 'wysiwyg', Digit8: 'ir', Digit9: 'sv' }[event.code]);
  }, true);
  return {
    restore() {
      pending = undefined;
      const snapshot = saved;
      saved = undefined;
      if (!snapshot || snapshot.mode === state.currentMode) return;
      // The delayed snapshot reselects text in the forward direction and can absorb the first edit.
      // Record the new view before restoring the user's selection. The previous view is already hidden.
      cancelNoteCheckpoint(state[snapshot.mode]);
      cancelNoteCheckpoint(state[state.currentMode]);
      queueMicrotask(() => {
        noteUndoCheckpoint(state);
        noteRestorePosition(editor, snapshot);
        if (state.currentMode === 'sv') pending = state.sv.element.value;
      });
    },
    preview() {
      const request = pending;
      pending = undefined;
      if (!request || request !== state.sv.element.value) return;
      requestAnimationFrame(() => {
        if (state.currentMode !== 'sv' || request !== state.sv.element.value) return;
        const preview = state.preview.element;
        preview.scrollTop = noteScrollRatio(state.sv.element) * (preview.scrollHeight - preview.clientHeight);
      });
    },
  };
}
