// Crops are reversible history entries; the source image and annotations keep their original coordinates.
export const imageEditorCrop = String.raw`
const cropButton = document.querySelector('#crop');
const cropOverlay = document.querySelector('#crop-overlay');
const cropSelection = document.querySelector('#crop-selection');
const cropApply = document.querySelector('#crop-apply');
const CROP_ACTION_SPACE = 60;
const CROP_MIN_SIZE = 44;
let cropping = null;
let cropDrag = null;

function activeCrop() {
  let bounds = null;
  for (const entry of strokes) {
    if (entry.tool === 'reset') bounds = null;
    if (entry.tool === 'crop') bounds = entry.bounds;
  }
  return bounds;
}
function cropBoxStyle(element, box) {
  Object.assign(element.style, { left: box.left + 'px', top: box.top + 'px',
    width: Math.max(0, box.right - box.left) + 'px', height: Math.max(0, box.bottom - box.top) + 'px' });
}
function positionCrop() {
  if (!cropping) return;
  const scale = viewport.scale;
  const canvasBox = canvas.getBoundingClientRect();
  const stageBox = stage.getBoundingClientRect();
  const offset = { left: canvasBox.left - stageBox.left, top: canvasBox.top - stageBox.top };
  cropBoxStyle(cropOverlay, { ...offset, right: offset.left + canvasBox.width,
    bottom: offset.top + canvasBox.height });
  const area = cropping.bounds;
  const box = { left: (area.left - imageBounds.left) * scale, top: (area.top - imageBounds.top) * scale,
    right: (area.right - imageBounds.left) * scale, bottom: (area.bottom - imageBounds.top) * scale };
  cropBoxStyle(cropSelection, box);
  const shades = {
    top: { left: 0, top: 0, right: canvasBox.width, bottom: box.top },
    bottom: { left: 0, top: box.bottom, right: canvasBox.width, bottom: canvasBox.height },
    left: { left: 0, top: box.top, right: box.left, bottom: box.bottom },
    right: { left: box.right, top: box.top, right: canvasBox.width, bottom: box.bottom },
  };
  Object.entries(shades).forEach(([edge, shade]) => cropBoxStyle(
    cropOverlay.querySelector('[data-shade="' + edge + '"]'), shade));
  cropApply.style.left = offset.left + canvasBox.width / 2 + 'px';
  cropApply.style.top = offset.top + canvasBox.height + 8 + 'px';
}
function stopCrop() {
  cropping = cropDrag = null;
  delete document.body.dataset.cropping;
  cropOverlay.hidden = cropApply.hidden = true;
  cropApply.disabled = false;
  cropButton.setAttribute('aria-pressed', 'false');
  render(); fit();
}
function startCrop() {
  if (!ready || saving || current || textDrag) return;
  if (cropping) { stopCrop(); return; }
  finishInlineText(true);
  setPanning(false);
  viewport.zoom = 1;
  viewport.x = viewport.y = 0;
  cropping = { bounds: { ...imageBounds }, limits: { ...imageBounds } };
  document.body.dataset.cropping = 'true';
  cropOverlay.hidden = cropApply.hidden = false;
  cropButton.setAttribute('aria-pressed', 'true');
  render(); fit();
}
function applyCrop() {
  if (!cropping || cropDrag) return;
  const bounds = Object.fromEntries(Object.entries(cropping.bounds).map(([key, value]) => [key, Math.round(value)]));
  if (Object.keys(bounds).some(key => bounds[key] !== imageBounds[key])) {
    strokes.push({ tool: 'crop', bounds });
    undone.length = 0;
  }
  stopCrop();
}
function moveCropArea(drag, delta) {
  const limits = cropping.limits;
  const bounds = { ...drag.bounds };
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const minWidth = Math.min(limits.right - limits.left, CROP_MIN_SIZE / viewport.scale);
  const minHeight = Math.min(limits.bottom - limits.top, CROP_MIN_SIZE / viewport.scale);
  if (drag.handle === 'move') {
    const x = clamp(delta.x, limits.left - bounds.left, limits.right - bounds.right);
    const y = clamp(delta.y, limits.top - bounds.top, limits.bottom - bounds.bottom);
    bounds.left += x; bounds.right += x; bounds.top += y; bounds.bottom += y;
  } else {
    if (drag.handle.includes('w')) bounds.left = clamp(bounds.left + delta.x, limits.left, bounds.right - minWidth);
    if (drag.handle.includes('e')) bounds.right = clamp(bounds.right + delta.x, bounds.left + minWidth, limits.right);
    if (drag.handle.includes('n')) bounds.top = clamp(bounds.top + delta.y, limits.top, bounds.bottom - minHeight);
    if (drag.handle.includes('s')) bounds.bottom = clamp(bounds.bottom + delta.y, bounds.top + minHeight, limits.bottom);
  }
  cropping.bounds = bounds;
  positionCrop();
}
cropSelection.addEventListener('pointerdown', event => {
  event.stopPropagation();
  if (!cropping || cropDrag || !event.isPrimary || event.button !== 0) return;
  event.preventDefault();
  cropDrag = { id: event.pointerId, handle: event.target.closest('[data-crop-handle]')?.dataset.cropHandle || 'move',
    bounds: { ...cropping.bounds }, x: event.clientX, y: event.clientY };
  cropSelection.setPointerCapture(event.pointerId);
  cropApply.disabled = true;
});
cropSelection.addEventListener('pointermove', event => {
  if (!cropDrag || event.pointerId !== cropDrag.id) return;
  event.preventDefault();
  moveCropArea(cropDrag, { x: (event.clientX - cropDrag.x) / viewport.scale,
    y: (event.clientY - cropDrag.y) / viewport.scale });
});
function finishCropDrag(event) {
  if (!cropDrag || event.pointerId !== cropDrag.id) return;
  if (event.type === 'pointercancel') cropping.bounds = cropDrag.bounds;
  cropDrag = null;
  cropApply.disabled = false;
  positionCrop();
}
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type =>
  cropSelection.addEventListener(type, finishCropDrag));
cropSelection.addEventListener('keydown', event => {
  if (!cropping || !event.key.startsWith('Arrow')) return;
  event.preventDefault();
  const distance = (event.shiftKey ? 10 : 1) / viewport.scale;
  const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const direction = directions[event.key];
  if (!direction) return;
  moveCropArea({ handle: event.target.dataset.cropHandle || 'move', bounds: { ...cropping.bounds } },
    { x: direction[0] * distance, y: direction[1] * distance });
});
cropButton.addEventListener('click', startCrop);
cropApply.addEventListener('pointerdown', event => event.stopPropagation());
cropApply.addEventListener('click', applyCrop);
`;
