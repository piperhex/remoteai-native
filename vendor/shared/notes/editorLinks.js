function noteReferenceUrl(link) {
  const label = link.dataset.linkLabel || link.querySelector('.vditor-ir__marker--link')?.textContent.slice(1, -1);
  const definitions = link.closest('.vditor-reset')?.querySelector('[data-type=link-ref-defs-block]');
  if (!definitions || !label) return;
  for (const line of definitions.textContent.split('\n')) {
    const match = /^\s*\[([^\]]+)\]:\s*(?:<([^>]+)>|(\S+))/.exec(line);
    if (match && match[1].toLowerCase() === label.toLowerCase()) return match[2] || match[3];
  }
}

// A browser caret can be on either side of the clicked glyph, or in the margin of a paragraph.
function noteHitOffset(node, offset, x, y) {
  const range = document.createRange();
  for (const at of [offset, offset - 1]) {
    if (at < 0 || at >= node.length) continue;
    range.setStart(node, at);
    range.setEnd(node, at + 1);
    const box = range.getBoundingClientRect();
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return at;
  }
}

function noteTextLink({ target, clientX: x, clientY: y }) {
  if (target.closest('code, .vditor-ir__marker, [data-type=link-ref-defs-block]')) return;
  const caret = document.caretPositionFromPoint?.(x, y);
  const fallback = !caret && document.caretRangeFromPoint?.(x, y);
  const node = caret?.offsetNode ?? fallback?.startContainer;
  if (node?.nodeType !== Node.TEXT_NODE || !target.contains(node)) return;
  let offset = noteHitOffset(node, caret?.offset ?? fallback.startOffset, x, y);
  if (offset === undefined) return;
  // Saving an undo bookmark may split an address into adjacent text nodes.
  for (let left = node.previousSibling; left?.nodeType === Node.TEXT_NODE; left = left.previousSibling) {
    offset += left.length;
  }
  const radius = 4096;
  const start = Math.max(offset - radius, 0);
  const text = node.wholeText.slice(start, offset + radius);
  if (/https?:\/\/|www\./i.test(text)) return { type: 'textLink', text, offset: offset - start };
}

function noteLinkTarget(link) {
  if (link.dataset.type === 'link-ref') return noteReferenceUrl(link);
  return link.getAttribute('href') || link.querySelector(':scope > .vditor-ir__marker--link')?.textContent;
}

function bindNoteLinks(host, send) {
  function activate(event) {
    const { target } = event;
    const link = target.closest('a, [data-type=a], [data-type=link-ref]');
    if (link) event.preventDefault();
    if (!event.isTrusted || event.button > 1 || event.shiftKey || event.altKey) return;
    if (!target.closest('.vditor-reset') || !window.getSelection()?.isCollapsed) return;
    if (target.closest('[data-type=code-block]')) return;
    if (!link) {
      const hit = noteTextLink(event);
      if (hit) send(hit);
      return;
    }
    // The URL and delimiters in an expanded Markdown link remain editable.
    if (target.closest('.vditor-ir__marker')) return;
    const url = noteLinkTarget(link);
    if (url) send({ type: 'openLink', url });
  }
  host.addEventListener('click', activate, true);
  host.addEventListener('auxclick', activate, true);
}
