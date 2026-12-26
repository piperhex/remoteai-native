function noteScrollRatio(viewport, top = viewport.scrollTop) {
  const room = viewport.scrollHeight - viewport.clientHeight;
  return room > 0 ? top / room : 0;
}

function noteSourceEdge(event, input) {
  if ((!event.ctrlKey && !event.metaKey) || event.isComposing || event.shiftKey) return;
  if (event.key === 'Home' && input.selectionStart === 0) return 'start';
  if (event.key === 'End' && input.selectionEnd === input.textLength) return 'end';
}

// A long introduction and a list of short paragraphs grow at different rates on a phone.
// Anchor the middle of the viewport to one block. Keep only a local reference and a fraction,
// never a copy of the text. The search uses layout already computed for the scroll event.
function noteMiddleBlock(input) {
  const middle = input.getBoundingClientRect().top + input.clientHeight / 2;
  const blocks = input.children;
  let start = 0;
  let end = blocks.length;
  while (start < end) {
    const index = (start + end) >>> 1;
    if (blocks[index].getBoundingClientRect().bottom < middle) start = index + 1;
    else end = index;
  }
  const node = blocks[start];
  const box = node?.getBoundingClientRect();
  if (box?.height) return { node, fraction: (middle - box.top) / box.height };
}

function noteReflowTop(input, block, progress) {
  if (block?.node.parentElement !== input) return progress * (input.scrollHeight - input.clientHeight);
  const box = block.node.getBoundingClientRect();
  const top = input.scrollTop + box.top - input.getBoundingClientRect().top;
  return top + block.fraction * box.height - input.clientHeight / 2;
}

// A narrower page rewraps earlier paragraphs without moving scrollTop. Use the last progress
// measured at the previous width, including when a reload arrives before ResizeObserver.
function bindNoteResize(input, host) {
  let width = 0;
  let progress = 0;
  let block;
  const source = input instanceof HTMLTextAreaElement;
  function record() {
    if (!width || width !== input.clientWidth) return;
    progress = noteScrollRatio(input);
    block = !source && progress > 0 && progress < 1 ? noteMiddleBlock(input) : undefined;
  }
  function resize() {
    const next = input.clientWidth;
    if (next && width && next !== width && !host.querySelector('.note-splitter[data-dragging]')) {
      input.scrollTop = noteReflowTop(input, block, progress);
    }
    width = next;
    record();
  }
  new ResizeObserver(resize).observe(input);
  input.addEventListener('scroll', record, { passive: true });
  if (source) input.addEventListener('input', record);
  return resize;
}

function bindNoteViewport(state, host) {
  const input = state.sv.element;
  const resize = {
    sv: bindNoteResize(input, host),
    ir: bindNoteResize(state.ir.element, host),
    wysiwyg: bindNoteResize(state.wysiwyg.element, host),
  };
  // Home or End can be followed by a resize before the browser delivers the scroll event.
  input.addEventListener('keyup', event => {
    const edge = noteSourceEdge(event, input);
    if (!edge) return;
    for (const view of [input, state.preview.element]) view.scrollTop = edge === 'start' ? 0 : view.scrollHeight;
    resize.sv();
  });
  return () => resize[state.currentMode]();
}
