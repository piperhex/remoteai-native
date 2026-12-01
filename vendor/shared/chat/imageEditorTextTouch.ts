// Touch editing keeps a readable input above the keyboard and previews its image-space text live.
export const imageEditorTextTouch = String.raw`
const TEXT_EDITOR_GAP = 16;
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
