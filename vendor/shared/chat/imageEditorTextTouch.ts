// Touch editing keeps a readable input above the keyboard and previews its image-space text live.
export const imageEditorTextTouch = String.raw`
const TEXT_EDITOR_GAP = 16;
const textCaret = document.querySelector('#text-caret');
function positionTouchCaret(stroke, layout, x, y) {
  const offset = inlineText.selectionDirection === 'backward' ? inlineText.selectionStart : inlineText.selectionEnd;
  const lines = inlineText.value.slice(0, offset).split('\n');
  const advance = drawing.measureText(lines[lines.length - 1]).width;
  Object.assign(textCaret.style, {
    left: x + advance * viewport.scale + 'px',
    top: y + (lines.length - 1) * layout.lineHeight * viewport.scale + 'px',
    height: stroke.width * BRUSH_SCALE * viewport.scale + 'px',
    backgroundColor: stroke.color,
  });
}
function syncTouchCaret() {
  if (textEditing?.touch) positionTextInput();
}
// WebViews differ on whether textarea selection changes fire on the field or the document.
inlineText?.addEventListener('select', syncTouchCaret);
document.addEventListener('selectionchange', syncTouchCaret);
function setTouchTextEditing(active) {
  document.body.toggleAttribute('data-touch-text', active);
}
function textEditorSpace() {
  return textEditing?.touch ? textEditor.offsetHeight + TEXT_EDITOR_GAP : 0;
}
document.querySelector('#text-actions').addEventListener('pointerdown', event => {
  // Keep the input focused until the explicit action; blur would commit before Cancel is handled.
  event.preventDefault();
  event.stopPropagation();
});
document.querySelector('#text-cancel').addEventListener('click', () => finishInlineText(false));
document.querySelector('#text-done').addEventListener('click', () => finishInlineText(true));
`;
