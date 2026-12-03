// Editable text keeps image coordinates; the DOM layer is only an interaction surface, never exported.
export const imageEditorText = String.raw`
const inlineText = document.querySelector('#inline-text');
const textEditor = document.querySelector('#text-editor');
const textTargets = new Map();
const TEXT_DRAG_THRESHOLD = 3;
const TOUCH_TEXT_DRAG_THRESHOLD = 8;
const TEXT_INPUT_PADDING = 4;
const TEXT_INPUT_BORDER = 1;
const TEXT_MIN_COLUMNS = 6;
let nextTextId = 1;
let textEditing = null;
let textDrag = null;

function textPreview(stroke) {
  return textDrag && textDrag.draft.id === stroke.id ? textDrag.draft : stroke;
}
function textFromTarget(target) {
  const id = target instanceof Element ? target.closest('[data-text-id]')?.dataset.textId : undefined;
  return id ? activeStrokes().find(stroke => String(stroke.id) === id) : undefined;
}
function textPosition(stroke) {
  const canvasBox = canvas.getBoundingClientRect();
  const stageBox = stage.getBoundingClientRect();
  return {
    x: canvasBox.left - stageBox.left + (stroke.points[0].x - imageBounds.left) * viewport.scale,
    y: canvasBox.top - stageBox.top + (stroke.points[0].y - imageBounds.top) * viewport.scale,
  };
}
function positionTextInput() {
  if (!textEditing) return;
  const stroke = textEditing.draft;
  const { x, y } = textPosition(stroke);
  const layout = textLayout(stroke);
  if (textEditing.touch) {
    positionTouchCaret(stroke, layout, x, y);
    const style = getComputedStyle(inlineText);
    inlineText.style.height = layout.lines.length * parseFloat(style.lineHeight)
      + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + TEXT_INPUT_BORDER * 2 + 'px';
    return;
  }
  const fontSize = stroke.width * BRUSH_SCALE * viewport.scale;
  const textWidth = Math.max(...layout.lines.map(line => drawing.measureText(line).width)) * viewport.scale;
  const inputWidth = Math.max(fontSize * TEXT_MIN_COLUMNS, textWidth + fontSize);
  Object.assign(inlineText.style, {
    left: x - TEXT_INPUT_PADDING + 'px', top: y - TEXT_INPUT_PADDING + 'px',
    width: inputWidth + (TEXT_INPUT_PADDING + TEXT_INPUT_BORDER) * 2 + 'px',
    height: layout.lines.length * layout.lineHeight * viewport.scale
      + (TEXT_INPUT_PADDING + TEXT_INPUT_BORDER) * 2 + 'px',
    fontSize: fontSize + 'px', lineHeight: layout.lineHeight * viewport.scale + 'px', color: stroke.color,
  });
}
function syncTextTargets(visible) {
  if (!inlineText) return;
  const ids = new Set();
  for (const stroke of visible) {
    if (stroke.tool !== 'text' || !stroke.text || stroke.id === undefined) continue;
    ids.add(stroke.id);
    let target = textTargets.get(stroke.id);
    if (!target) {
      target = document.createElement('div');
      target.className = 'text-annotation';
      target.dataset.textId = String(stroke.id);
      target.tabIndex = 0;
      target.setAttribute('role', 'button');
      stage.append(target);
      textTargets.set(stroke.id, target);
    }
    const bounds = textLayout(stroke).bounds;
    const { x, y } = textPosition(stroke);
    target.setAttribute('aria-label', stroke.text);
    target.hidden = textEditing?.draft.id === stroke.id || !!cropping
      || bounds.right < imageBounds.left || bounds.left > imageBounds.right
      || bounds.bottom < imageBounds.top || bounds.top > imageBounds.bottom;
    Object.assign(target.style, {
      left: x + (bounds.left - stroke.points[0].x) * viewport.scale + 'px',
      top: y + (bounds.top - stroke.points[0].y) * viewport.scale + 'px',
      width: Math.max(1, (bounds.right - bounds.left) * viewport.scale) + 'px',
      height: Math.max(1, (bounds.bottom - bounds.top) * viewport.scale) + 'px',
      pointerEvents: viewport.panning || tool === 'eraser' || tool === 'mosaic' ? 'none' : 'auto',
    });
  }
  for (const [id, target] of textTargets) {
    if (!ids.has(id)) { target.remove(); textTargets.delete(id); }
  }
  positionTextInput();
}
function openInlineText(stroke, original, touch = false) {
  finishInlineText(true);
  touch = touch || !config.desktop || matchMedia('(pointer: coarse)').matches;
  textEditing = { original, touch, draft: { ...stroke, id: stroke.id ?? nextTextId++, text: stroke.text || '' } };
  setTouchTextEditing(touch);
  inlineText.value = textEditing.draft.text;
  textEditor.hidden = false;
  inlineText.hidden = false;
  render();
  positionTextInput();
  if (touch) fit();
  inlineText.focus({ preventScroll: true });
  inlineText.setSelectionRange(inlineText.value.length, inlineText.value.length);
  syncTouchCaret();
}
function finishInlineText(commit) {
  if (!textEditing) return;
  const editing = textEditing;
  textEditing = null;
  // Let the keyboard finish composition while the field is still visible.
  inlineText.blur();
  const text = inlineText.value.trim();
  textEditor.hidden = true;
  inlineText.hidden = true;
  setTouchTextEditing(false);
  if (commit) recordText({ ...editing.draft, text }, editing.original);
  render();
  fit();
}
inlineText?.addEventListener('pointerdown', event => event.stopPropagation());
inlineText?.addEventListener('input', () => {
  if (!textEditing) return;
  textEditing.draft.text = inlineText.value;
  render();
  positionTextInput();
  if (textEditing.touch) fit();
});
inlineText?.addEventListener('blur', () => finishInlineText(true));
inlineText?.addEventListener('keydown', event => {
  if (event.isComposing || event.keyCode === 229) return;
  // The phone keyboard's Return key is the touch equivalent of Shift+Enter.
  if (event.key === 'Enter' && textEditing?.touch) return;
  if (event.key !== 'Escape' && (event.key !== 'Enter' || event.shiftKey)) return;
  event.preventDefault();
  event.stopPropagation();
  finishInlineText(event.key === 'Enter');
});
function beginTextDrag(event) {
  const stroke = textFromTarget(event.target);
  if (!stroke) return false;
  event.preventDefault();
  textDrag = { id: event.pointerId, touch: event.pointerType === 'touch', original: stroke, draft: stroke,
    start: point(event), x: event.clientX, y: event.clientY, moved: false };
  event.target.setPointerCapture(event.pointerId);
  return true;
}
function moveText(event) {
  if (textDrag?.id !== event.pointerId) return false;
  event.preventDefault();
  const drag = textDrag;
  const threshold = drag.touch ? TOUCH_TEXT_DRAG_THRESHOLD : TEXT_DRAG_THRESHOLD;
  if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < threshold) return true;
  drag.moved = true;
  const next = point(event), origin = drag.original.points[0];
  drag.draft = { ...drag.original, points: [{ x: origin.x + next.x - drag.start.x,
    y: origin.y + next.y - drag.start.y }] };
  render();
  return true;
}
function finishTextDrag(event) {
  if (textDrag?.id !== event.pointerId) return false;
  const drag = textDrag;
  textDrag = null;
  if (event.type === 'pointerup' && drag.moved) recordText(drag.draft, drag.original);
  if (event.type === 'pointerup' && !drag.moved && drag.touch) {
    openInlineText(drag.original, drag.original, true);
    return true;
  }
  render();
  fit();
  return true;
}
stage.addEventListener('dblclick', event => {
  if (!ready || saving || viewport.panning) return;
  const stroke = textFromTarget(event.target);
  if (!stroke) return;
  event.preventDefault();
  openInlineText(stroke, stroke);
});
stage.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing || saving) return;
  const stroke = textFromTarget(event.target);
  if (!stroke) return;
  event.preventDefault();
  event.stopPropagation();
  openInlineText(stroke, stroke);
});
`;
