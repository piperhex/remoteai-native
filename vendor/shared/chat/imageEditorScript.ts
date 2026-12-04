import { imageEditorDrawing } from './imageEditorDrawing';
import { imageEditorDialogScript } from './imageEditorDialogScript';
import { imageEditorViewport } from './imageEditorViewport';
import { imageEditorBounds } from './imageEditorBounds';
import { imageEditorHistory } from './imageEditorHistory';
import { imageEditorText } from './imageEditorText';
import { imageEditorTextTouch } from './imageEditorTextTouch';
import { imageEditorCrop } from './imageEditorCrop';
import { imageEditorMosaicCursor } from './imageEditorMosaicCursor';

// Kept as a self-contained script so it runs identically in the native WebView and sandboxed iframe.
export const imageEditorScript = String.raw`
const canvas = document.querySelector('canvas');
const context = canvas.getContext('2d');
const stage = document.querySelector('#stage');
const notice = document.querySelector('#notice');
const done = document.querySelector('#done');
const undo = document.querySelector('#undo');
const redo = document.querySelector('#redo');
const reset = document.querySelector('#reset');
const image = new Image();
const strokes = [];
const undone = [];
let current = null;
let pointer = null;
let tool = 'pen';
let color = '#ef4444';
let width = config.desktop ? 4 : 6;
let ready = false;
let saving = false;
const FREEHAND_TOOLS = new Set(['pen', 'mosaic', 'eraser']);
const STROKE_REFERENCE_EDGE = 600;

${imageEditorDrawing}
${imageEditorBounds}
${imageEditorHistory}
${imageEditorText}
${imageEditorTextTouch}
${imageEditorDialogScript}
${imageEditorViewport}
${imageEditorCrop}
${imageEditorMosaicCursor}

function send(message) {
  const payload = JSON.stringify(message);
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(payload);
  else window.parent.postMessage(payload, '*');
}
function showNotice(message, error = false) {
  notice.textContent = message;
  notice.dataset.error = String(error);
}
function render() {
  if (!ready) return;
  const visibleStrokes = activeStrokes().map(textPreview);
  if (current) visibleStrokes.push(current);
  resizeDrawingArea(textEditing
    ? [...visibleStrokes.filter(stroke => stroke.id !== textEditing.draft.id), textEditing.draft] : visibleStrokes);
  drawing.clearRect(0, 0, layer.width, layer.height);
  drawing.save();
  drawing.translate(-imageBounds.left, -imageBounds.top);
  visibleStrokes.forEach(stroke => {
    if (!textEditing || stroke.id !== textEditing.draft.id) drawStroke(stroke);
  });
  if (textEditing?.touch) drawStroke(textEditing.draft);
  drawing.restore();
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, -imageBounds.left, -imageBounds.top);
  context.drawImage(layer, 0, 0);
  syncTextTargets(visibleStrokes);
  const busy = !!current || !!textDrag || saving || !!cropping;
  undo.disabled = !strokes.length || busy;
  redo.disabled = !undone.length || busy;
  redo.hidden = !config.desktop && !undone.length;
  reset.disabled = (!visibleStrokes.length && !activeCrop()) || busy;
  done.disabled = busy;
  cropButton.disabled = !!current || !!textDrag || saving;
  document.querySelectorAll('#tools button, #colors button, #widths button, #pan, #fit, #stroke-width')
    .forEach(button => { button.disabled = !!cropping || saving; });
  if (zoomOut) {
    zoomOut.disabled = !!cropping || saving || viewport.zoom <= MIN_ZOOM;
    zoomIn.disabled = !!cropping || saving || viewport.zoom >= MAX_ZOOM;
  }
}
function point(event) {
  const bounds = canvas.getBoundingClientRect();
  return { x: imageBounds.left + (event.clientX - bounds.left) * canvas.width / bounds.width,
    y: imageBounds.top + (event.clientY - bounds.top) * canvas.height / bounds.height };
}
stage.addEventListener('pointerdown', (event) => {
  if (!ready || saving || cropping || viewport.panning
    || pointer !== null || !event.isPrimary || event.button !== 0) return;
  finishInlineText(true);
  if (beginTextDrag(event)) return;
  event.preventDefault();
  pointer = event.pointerId;
  stage.setPointerCapture(pointer);
  current = { tool, color, width: config.desktop ? width
    : width * Math.max(image.naturalWidth, image.naturalHeight) / STROKE_REFERENCE_EDGE,
    points: [point(event)] };
  render();
});
stage.addEventListener('pointermove', (event) => {
  if (moveText(event)) return;
  if (event.pointerId !== pointer || !current) return;
  event.preventDefault();
  const next = point(event);
  if (current.tool === 'text') return;
  if (FREEHAND_TOOLS.has(current.tool)) current.points.push(next);
  else current.points = [current.points[0], next];
  render();
});
function finish(event) {
  if (finishTextDrag(event)) return;
  if (event.pointerId !== pointer || !current) return;
  if (event.type === 'pointerup') {
    const next = point(event);
    if (FREEHAND_TOOLS.has(current.tool)) current.points.push(next);
    else current.points = [current.points[0], next];
    if (current.tool === 'text') openInlineText(current, undefined, event.pointerType === 'touch');
    else { strokes.push(current); undone.length = 0; }
  }
  current = null;
  pointer = null;
  render();
  fit();
}
stage.addEventListener('pointerup', finish);
stage.addEventListener('pointercancel', finish);
stage.addEventListener('lostpointercapture', finish);
function selectButton(selector, button) {
  document.querySelectorAll(selector).forEach(item => item.setAttribute('aria-pressed', String(item === button)));
}
function updateToolHint() {
  const hints = { text: config.labels.textHint, eraser: config.labels.eraserHint };
  if (ready) showNotice(hints[tool] || config.labels.hint);
  syncTextTargets(activeStrokes());
}
document.querySelectorAll('[data-tool]').forEach((button) => button.addEventListener('click', () => {
  tool = button.dataset.tool;
  setPanning(false);
  selectButton('[data-tool]', button);
  updateToolHint();
}));
document.querySelectorAll('[data-color]').forEach((button) => button.addEventListener('click', () => {
  color = button.dataset.color;
  selectButton('#colors button', button);
}));
document.querySelectorAll('[data-width]').forEach((button) => button.addEventListener('click', () => {
  width = Number(button.dataset.width);
  selectButton('[data-width]', button);
  syncWidth();
}));
undo.addEventListener('click', () => { if (strokes.length) undone.push(strokes.pop()); render(); });
redo.addEventListener('click', () => { if (undone.length) strokes.push(undone.pop()); render(); });
reset.addEventListener('click', () => { strokes.push({ tool: 'reset' }); undone.length = 0; render(); });
document.querySelector('#cancel').addEventListener('click', () => send({ type: 'cancel' }));
window.addEventListener('keydown', (event) => {
  if (document.querySelector('dialog[open]') || event.defaultPrevented || event.isComposing) return;
  if (event.key === 'Escape') {
    if (cropping) { event.preventDefault(); stopCrop(); cropButton.focus(); }
    else send({ type: 'cancel' });
  }
  if (event.defaultPrevented || event.isComposing || event.altKey
    || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return;
  if (event.target instanceof HTMLElement
    && event.target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) (event.shiftKey ? redo : undo).click();
});
function exportImage() {
  if (!activeStrokes().length && !activeCrop()) return config.dataUrl;
  const output = document.createElement('canvas');
  const outputContext = output.getContext('2d');
  let edge = Math.min(config.maxEdge, Math.max(canvas.width, canvas.height));
  // The original can be smaller than the normal compression floor.
  const floor = Math.min(128, edge);
  while (edge >= floor) {
    const scale = edge / Math.max(canvas.width, canvas.height);
    output.width = Math.max(1, Math.round(canvas.width * scale));
    output.height = Math.max(1, Math.round(canvas.height * scale));
    outputContext.drawImage(canvas, 0, 0, output.width, output.height);
    for (const quality of [0.8, 0.65, 0.5]) {
      const url = output.toDataURL('image/jpeg', quality);
      if (url.length * 3 / 4 <= config.targetBytes) return url;
    }
    edge = Math.floor(edge / 2);
  }
  throw new Error('image-too-large');
}
done.addEventListener('click', () => {
  if (!ready || current || saving || cropping) return;
  finishInlineText(true);
  saving = true;
  syncMosaicCursor();
  render();
  showNotice(config.labels.saving);
  // Let the saving state paint before encoding on the WebView thread.
  setTimeout(() => {
    try { send({ type: 'save', dataUrl: exportImage() }); }
    catch { showNotice(config.labels.saveFailed, true); }
    finally { saving = false; syncMosaicCursor(); render(); }
  }, 30);
});
image.onload = () => {
  if (!context || !drawing || !mosaicContext || !brushContext) {
    showNotice(config.labels.unavailable, true); return;
  }
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  imageBounds = { left: 0, top: 0, right: canvas.width, bottom: canvas.height };
  prepareLayers();
  ready = true;
  fit(); render();
  showNotice(config.labels.hint);
};
image.onerror = () => { showNotice(config.labels.readFailed, true); };
new ResizeObserver(fit).observe(stage);
image.src = config.dataUrl;
document.documentElement.dataset.editorInitialized = 'true';
`;
