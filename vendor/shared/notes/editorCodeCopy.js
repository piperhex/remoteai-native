// Vditor's default inline click handler is blocked by the note's script policy.
// Build a real button before the preview enters the document. No hidden textarea in the editable tree.
function noteCodeMenu(label) {
  return (code, menu) => {
    menu.replaceChildren();
    menu.contentEditable = 'false';
    const button = noteReadingButton(menu, label, 'copyCode');
    button.className = 'note-copy-code';
    button.disabled = !code.textContent.replace(/\n$/, '');
  };
}

// Preview elements are rebuilt when undoing edits or changing the view. Delegate from the stable host.
function bindNoteCodeCopy(host, send) {
  const find = event => event.target.closest('.vditor-reset pre > .vditor-copy > button.note-copy-code');
  const preserve = event => {
    if (!find(event)) return;
    event.stopPropagation();
    if (event.type === 'mousedown') event.preventDefault();
  };
  host.addEventListener('mousedown', preserve, true);
  host.addEventListener('touchstart', preserve, { capture: true, passive: true });
  // Let Enter and Space activate the button without Vditor editing the underlying block.
  host.addEventListener('keydown', preserve, true);
  host.addEventListener('keyup', preserve, true);
  host.addEventListener('click', event => {
    const button = find(event);
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const code = button.parentElement.nextElementSibling;
    if (!event.isTrusted || button.disabled || code?.tagName !== 'CODE') return;
    // The renderer appends one line break. Keep indentation and any deliberate blank lines.
    const text = code.textContent.replace(/\n$/, '');
    if (text) send({ type: 'copyCode', text });
  }, true);
}
