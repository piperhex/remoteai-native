export const imageEditorMosaicCursor = String.raw`
const mosaicCursor = document.querySelector('#mosaic-cursor');
let hoverPoint = null;

function syncMosaicCursor() {
  if (!mosaicCursor) return;
  if (!hoverPoint || !ready || tool !== 'mosaic' || viewport.panning || cropping || saving) {
    stage.classList.remove('show-mosaic-cursor');
    return;
  }
  const bounds = stage.getBoundingClientRect();
  const { x, y } = hoverPoint;
  // A captured drawing pointer can move beyond the stage before it is released.
  const inside = x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom;
  stage.classList.toggle('show-mosaic-cursor', inside);
  if (!inside) return;
  mosaicCursor.style.left = x - bounds.left + 'px';
  mosaicCursor.style.top = y - bounds.top + 'px';
  const diameter = (current?.width ?? width) * BRUSH_SCALE * viewport.scale;
  mosaicCursor.style.setProperty('--diameter', diameter + 'px');
}
if (mosaicCursor) {
  const track = event => {
    if (!event.isPrimary) return;
    hoverPoint = event.pointerType === 'touch' ? null : { x: event.clientX, y: event.clientY };
    syncMosaicCursor();
  };
  const clear = () => { hoverPoint = null; syncMosaicCursor(); };
  for (const type of ['pointerenter', 'pointermove', 'pointerdown']) stage.addEventListener(type, track);
  stage.addEventListener('pointerleave', clear);
  stage.addEventListener('pointercancel', clear);
  window.addEventListener('blur', clear);
}
`;
