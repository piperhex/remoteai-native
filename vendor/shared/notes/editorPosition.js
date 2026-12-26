const noteHeadingSelector = ':scope > :is(h1, h2, h3, h4, h5, h6)';
const noteDecorations = [
  '.vditor-ir__marker:not(.vditor-ir__marker--pre)', '.vditor-ir__preview', '.vditor-wysiwyg__preview',
  '[data-type=code-block-open-marker]', '[data-type=code-block-close-marker]', '.vditor-copy',
  '[data-type=toc-block]', '[contenteditable=false]', 'wbr',
].join(',');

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

function notePositionSnapshot(state, scrollTop) {
  const mode = state.currentMode;
  const input = state[mode].element;
  const top = scrollTop ?? input.scrollTop;
  const ratio = noteScrollRatio(input, top);
  if (mode === 'sv') {
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const backwards = input.selectionDirection === 'backward';
    const caret = noteSourceTop(input, backwards ? start : end);
    const visible = caret >= top && caret < top + input.clientHeight;
    return { mode, ratio, visible, markdown: input.value, selection: { start, end, backwards } };
  }
  const current = window.getSelection();
  if (!current?.rangeCount || !input.contains(current.focusNode)) return { mode, ratio };
  const range = current.getRangeAt(0);
  const caret = range.getBoundingClientRect();
  const box = input.getBoundingClientRect();
  const shift = top - input.scrollTop;
  const visible = caret.bottom >= box.top + shift && caret.top <= box.bottom + shift;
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

function noteRestorePosition(editor, saved, resume = false) {
  const state = editor.vditor;
  const mode = state.currentMode;
  const input = state[mode].element;
  const markdown = saved.markdown ?? (mode === 'sv' ? input.value : editor.getValue());
  const offsets = noteSavedOffsets(saved, markdown);
  let top;
  // On WebKit a newly loaded frame can have focus while focus() on its editable is still
  // ignored. Setting the range in that frame restores the editing context as well.
  const active = document.activeElement === input;
  if (offsets && (active || resume && document.hasFocus() && document.activeElement === document.body)) {
    top = mode === 'sv' ? notePositionSource(input, offsets) : notePositionRich(input, offsets, markdown);
  }
  let scroll = saved.ratio * (input.scrollHeight - input.clientHeight);
  if (saved.visible !== false && top !== undefined && (top < scroll || top > scroll + input.clientHeight - 28)) {
    scroll = top - input.clientHeight / 3;
  }
  input.scrollTop = scroll;
}

function noteBookmark(editor, markdown) {
  const state = editor.vditor;
  const mode = state.currentMode;
  const input = state[mode].element;
  // WebKit may scroll to the first paragraph between a panel closing and the next paint.
  // Carry the intended position if another language switch arrives during that interval.
  const top = notePanelPositions.get(input)?.scroll.top;
  const clamp = value => Math.max(0, Math.min(1, value));
  const position = { mode, ratio: clamp(noteScrollRatio(input, top)) };
  const preview = state.preview.element;
  if (mode === 'sv' && preview.scrollHeight > preview.clientHeight) position.preview = clamp(noteScrollRatio(preview));
  if (document.activeElement !== input || !document.hasFocus()) return position;
  const snapshot = notePositionSnapshot(state, top);
  const selection = noteSavedOffsets(snapshot, markdown);
  if (selection) {
    position.selection = { ...selection, backwards: !!selection.backwards };
    position.visible = snapshot.visible;
  } else if (!input.textContent) {
    // An empty editable has no text runs yet, but should still accept the first keystroke.
    position.selection = { start: 0, end: 0, backwards: false };
  }
  return position;
}

function bindNoteBookmarks({ host, composing, flush, send }) {
  let pending;
  let snapshot;
  function reply() {
    if (pending === undefined || !snapshot || composing()) return;
    const id = pending;
    pending = undefined;
    const markdown = flush();
    send({ type: 'bookmark', request: id, position: snapshot(markdown) });
  }
  function request(id) {
    if (!Number.isSafeInteger(id) || id < 0) return;
    pending = id;
    if (composing()) send({ type: 'bookmark', request: id, composing: true });
    else reply();
  }
  // A second switch may arrive after the frame handshake but before Vditor has rendered the first.
  function ready(capture) {
    snapshot = capture;
    reply();
  }
  host.addEventListener('compositionend', () => {
    if (pending !== undefined) queueMicrotask(reply);
  });
  return { request, ready };
}

function resumeNotePosition(editor, position, focus) {
  const state = editor.vditor;
  const input = state[position.mode].element;
  if (!position.selection || !focus) return noteRestorePosition(editor, position);
  function restore() {
    input.focus({ preventScroll: true });
    noteRestorePosition(editor, position, true);
  }
  restore();
  // WebKit can drop focus during the first layout of a new sandbox. Only retry while
  // the frame still owns focus and no other control or view has taken over.
  requestAnimationFrame(() => {
    if (state.currentMode !== position.mode || !document.hasFocus()) return;
    if (document.activeElement === document.body) restore();
  });
}

function bindNotePosition(editor, host) {
  const state = editor.vditor;
  const resize = bindNoteViewport(state, host);
  let saved;
  let pending;
  let previewRatio;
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
    bookmark(markdown) {
      resize();
      return noteBookmark(editor, markdown);
    },
    resume(position, focus) {
      if (!position || position.mode !== state.currentMode) return;
      resumeNotePosition(editor, position, focus);
      if (state.currentMode !== 'sv') return;
      previewRatio = position.preview;
      pending = state.sv.element.value;
    },
    restore() {
      pending = undefined;
      previewRatio = undefined;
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
      const progress = previewRatio;
      pending = undefined;
      previewRatio = undefined;
      if (!request || request !== state.sv.element.value) return;
      requestAnimationFrame(() => {
        if (state.currentMode !== 'sv' || request !== state.sv.element.value) return;
        const preview = state.preview.element;
        const ratio = progress ?? noteScrollRatio(state.sv.element);
        preview.scrollTop = ratio * (preview.scrollHeight - preview.clientHeight);
      });
    },
  };
}
