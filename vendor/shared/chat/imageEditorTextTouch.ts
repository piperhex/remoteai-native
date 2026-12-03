// Touch editing keeps a readable input above the keyboard and previews its image-space text live.
export const imageEditorTextTouch = String.raw`
const TEXT_EDITOR_GAP = 16;
const textCaret = document.querySelector('#text-caret');
function positionTouchCaret(stroke, layout, x, y) {
  const offset = inlineText.selectionDirection === 'backward' ? inlineText.selectionStart : inlineText.selectionEnd;
  const lines = inlineText.value.slice(0, offset).split('\n');
  const lineIndex = lines.length - 1;
  const advance = drawing.measureText(lines[lineIndex]).width;
  let ink = drawing.measureText(layout.lines[lineIndex]);
  // Empty lines and spaces have no ink. Use the current font's cap height until a glyph is drawn.
  if (ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent <= 0) ink = drawing.measureText('M');
  const lineTop = lineIndex * layout.lineHeight - ink.actualBoundingBoxAscent;
  Object.assign(textCaret.style, {
    left: x + advance * viewport.scale + 'px',
    top: y + lineTop * viewport.scale + 'px',
    height: (ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent) * viewport.scale + 'px',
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
const textActions = document.querySelector('#text-actions');
textActions.addEventListener('pointerdown', event => event.stopPropagation());
// Preserve the field's focus through the click. Canceling pointerdown also suppresses taps in WebKit.
textActions.addEventListener('mousedown', event => event.preventDefault());
document.querySelector('#text-cancel').addEventListener('click', () => finishInlineText(false));
document.querySelector('#text-done').addEventListener('click', () => finishInlineText(true));
`;
