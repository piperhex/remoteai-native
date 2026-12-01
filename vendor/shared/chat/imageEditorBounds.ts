// Bounds stay in original-image coordinates, including negative positions outside the photo.
export const imageEditorBounds = String.raw`
let imageBounds = { left: 0, top: 0, right: 1, bottom: 1 };
const EDGE_PADDING = 1;

function arrowHeadPoints(start, end, width) {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const length = Math.min(width * 5, Math.hypot(end.x - start.x, end.y - start.y) / 2);
  return [-Math.PI / 6, Math.PI / 6].map(offset => ({
    x: end.x - length * Math.cos(angle + offset), y: end.y - length * Math.sin(angle + offset),
  }));
}
function strokeBounds(stroke) {
  if (stroke.tool === 'eraser' || stroke.tool === 'mosaic') return null;
  if (stroke.tool === 'text') return stroke.text ? textLayout(stroke).bounds : null;
  const end = stroke.points[stroke.points.length - 1];
  const points = stroke.tool === 'arrow'
    ? [...stroke.points, ...arrowHeadPoints(stroke.points[0], end, stroke.width)] : stroke.points;
  const padding = stroke.width / 2 + EDGE_PADDING;
  const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const point of points) {
    bounds.left = Math.min(bounds.left, point.x - padding);
    bounds.top = Math.min(bounds.top, point.y - padding);
    bounds.right = Math.max(bounds.right, point.x + padding);
    bounds.bottom = Math.max(bounds.bottom, point.y + padding);
  }
  return bounds;
}
function resizeDrawingArea(visibleStrokes) {
  const crop = activeCrop();
  const next = crop ? { ...crop } : { left: 0, top: 0, right: image.naturalWidth, bottom: image.naturalHeight };
  for (const stroke of crop ? [] : visibleStrokes) {
    const bounds = strokeBounds(stroke);
    if (!bounds) continue;
    next.left = Math.min(next.left, Math.floor(bounds.left));
    next.top = Math.min(next.top, Math.floor(bounds.top));
    next.right = Math.max(next.right, Math.ceil(bounds.right));
    next.bottom = Math.max(next.bottom, Math.ceil(bounds.bottom));
  }
  if (Object.keys(next).every(key => next[key] === imageBounds[key])) return;
  imageBounds = next;
  canvas.style.borderRadius = next.left < 0 || next.top < 0
    || next.right > image.naturalWidth || next.bottom > image.naturalHeight ? '0' : '';
  canvas.width = layer.width = brush.width = next.right - next.left;
  canvas.height = layer.height = brush.height = next.bottom - next.top;
  // Keep the image under the pointer while drawing; fit the complete result after the gesture.
  if (current || textDrag) positionCanvas();
  else fit();
}
`;
