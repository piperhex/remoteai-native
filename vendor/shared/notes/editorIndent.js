// Markdown treats a leading tab or four ASCII spaces as an indented code block.
// En spaces keep the paragraph intact when Vditor normalizes non-breaking spaces on save.
const noteParagraphTab = '\u2002'.repeat(4);
const noteIndentPrefix = /^(\t|[ \u2002]{1,4})/;

// A selection ending at column zero leaves that last line untouched.
function noteIndentedLines(value, start, end, outdent) {
  const from = start ? value.lastIndexOf('\n', start - 1) + 1 : 0;
  const right = value.indexOf('\n', end > start ? end - 1 : end);
  const to = right < 0 ? value.length : right;
  const lines = value.slice(from, to).split('\n');
  const next = lines.map(line => outdent ? line.replace(noteIndentPrefix, '') : '\t' + line);
  const text = next.join('\n');
  const delta = text.length - (to - from);
  if (!delta) return;
  const first = Math.max(from, start + next[0].length - lines[0].length);
  const last = from + text.length - next.at(-1).length;
  return { from, to, text, start: first, end: Math.max(last, end + delta) };
}

function noteSourceIndent(input, outdent) {
  const edit = noteIndentedLines(input.value, input.selectionStart, input.selectionEnd, outdent);
  if (!edit) return;
  const direction = input.selectionDirection;
  return () => {
    input.setRangeText(edit.text, edit.from, edit.to);
    input.setSelectionRange(edit.start, edit.end, direction);
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
  };
}

function noteCodeIndent(input, code, range, outdent) {
  const prefix = document.createRange();
  prefix.selectNodeContents(code);
  prefix.setEnd(range.startContainer, range.startOffset);
  const start = prefix.toString().length;
  const value = code.textContent;
  const edit = range.collapsed && !outdent
    ? { text: '\t', from: start, to: start, start: start + 1, end: start + 1 }
    : noteIndentedLines(value, start, start + range.toString().length, outdent);
  if (!edit) return;
  const selection = window.getSelection();
  const backwards = !range.collapsed && selection.focusNode === range.startContainer &&
    selection.focusOffset === range.startOffset;
  return () => {
    code.textContent = value.slice(0, edit.from) + edit.text + value.slice(edit.to);
    selection.collapse(code.firstChild ?? code, edit.start);
    // Vditor reparses this block and regenerates the highlighted result on input.
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    const current = noteIndentElement(selection.focusNode)?.closest('code');
    if (!current || !input.contains(current)) return;
    current.normalize();
    const node = current.firstChild;
    if (!node || node.length < edit.end) return;
    const { start, end } = edit;
    selection.setBaseAndExtent(node, backwards ? end : start, node, backwards ? start : end);
  };
}

function noteIndentElement(node) {
  return node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
}

function noteLeadingTab(input, range, start) {
  const paragraph = start.closest('p');
  if (!paragraph && (start !== input || input.firstChild)) return false;
  const prefix = document.createRange();
  prefix.selectNodeContents(paragraph ?? input);
  prefix.setEnd(range.startContainer, range.startOffset);
  if (/[^\t \u00a0\u2002\u200b]/.test(prefix.toString())) return false;
  return () => {
    const tab = document.createTextNode(noteParagraphTab);
    if (paragraph) range.insertNode(tab);
    else {
      const first = document.createElement('p');
      first.dataset.block = '0';
      first.append(tab);
      input.append(first);
    }
    window.getSelection().collapse(tab, tab.length);
  };
}

function noteParagraphIndent(input, range, outdent) {
  const selected = Array.from(input.querySelectorAll('p, h1, h2, h3, h4, h5, h6'))
    .filter(block => range.intersectsNode(block) && !block.closest('li, table, [contenteditable=false]'));
  if (!selected.length) return;
  return () => {
    // Edit only the leading whitespace. Replacing a DOM selection would discard inline formatting.
    for (const block of selected) {
      if (!outdent) block.prepend(noteParagraphTab);
      else {
        block.normalize();
        const node = block.firstChild;
        const indent = node?.data?.match(noteIndentPrefix);
        if (indent) node.deleteData(0, indent[0].length);
      }
    }
  };
}

function noteRichIndent(input, outdent) {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return false;
  const range = selection.getRangeAt(0);
  if (!input.contains(range.commonAncestorContainer)) return false;
  const start = noteIndentElement(range.startContainer);
  // Keep cell navigation, list nesting and the language picker with Vditor.
  if (start.closest('li, td, th, [data-type=code-block-info]')) return false;
  const code = start.closest('.vditor-ir__marker--pre > code, .vditor-wysiwyg__pre > code');
  if (code?.contains(range.endContainer)) return noteCodeIndent(input, code, range, outdent);
  if (!outdent && selection.isCollapsed) return noteLeadingTab(input, range, start);
  return noteParagraphIndent(input, range, outdent);
}

function noteModifiedTab(event, composing) {
  return event.defaultPrevented || composing() || event.isComposing || event.keyCode === 229 ||
    event.ctrlKey || event.metaKey || event.altKey;
}

function bindNoteIndent(editor, host, flush, composing) {
  host.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const mode = editor.getCurrentMode();
    const input = editor.vditor[mode].element;
    if (event.target !== input) return;
    if (noteModifiedTab(event, composing)) {
      event.stopPropagation();
      return;
    }
    let edit;
    if (mode === 'sv') {
      if (!event.shiftKey && input.selectionStart === input.selectionEnd) return;
      edit = noteSourceIndent(input, event.shiftKey);
    } else {
      edit = noteRichIndent(input, event.shiftKey);
      if (edit === false) return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (edit) editNoteContent(editor, flush, edit);
  }, true);
}
