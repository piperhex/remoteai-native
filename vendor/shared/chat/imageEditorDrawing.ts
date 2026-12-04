// All drawing uses image coordinates; resizing the preview never changes the exported pixels.
export const imageEditorDrawing = String.raw`
const layer = document.createElement('canvas');
const drawing = layer.getContext('2d');
const mosaic = document.createElement('canvas');
const mosaicContext = mosaic.getContext('2d');
const brush = document.createElement('canvas');
const brushContext = brush.getContext('2d');
const BRUSH_SCALE = 5;
const MOSAIC_COLUMNS = 60;

function prepareLayers() {
  layer.width = brush.width = canvas.width;
  layer.height = brush.height = canvas.height;
  const scale = MOSAIC_COLUMNS / Math.max(image.naturalWidth, image.naturalHeight);
  mosaic.width = Math.max(1, Math.round(image.naturalWidth * scale));
  mosaic.height = Math.max(1, Math.round(image.naturalHeight * scale));
  mosaicContext.drawImage(image, 0, 0, mosaic.width, mosaic.height);
}
function drawPath(target, stroke) {
  const start = stroke.points[0];
  target.beginPath();
  if (stroke.points.every(point => point.x === start.x && point.y === start.y)) {
    target.arc(start.x, start.y, target.lineWidth / 2, 0, Math.PI * 2);
    target.fill();
    return;
  }
  target.moveTo(start.x, start.y);
  stroke.points.slice(1).forEach(point => target.lineTo(point.x, point.y));
  if (stroke.tool === 'arrow') {
    const end = stroke.points[stroke.points.length - 1];
    const [left, right] = arrowHeadPoints(start, end, stroke.width);
    target.moveTo(left.x, left.y);
    target.lineTo(end.x, end.y);
    target.lineTo(right.x, right.y);
  }
  // Paint the path once so translucent caps and arrowheads keep the same opacity.
  target.stroke();
}
function drawMosaic(stroke) {
  brushContext.clearRect(0, 0, brush.width, brush.height);
  brushContext.save();
  brushContext.translate(-imageBounds.left, -imageBounds.top);
  brushContext.lineWidth = stroke.width * BRUSH_SCALE;
  brushContext.lineCap = brushContext.lineJoin = 'round';
  drawPath(brushContext, stroke);
  brushContext.globalCompositeOperation = 'source-in';
  brushContext.imageSmoothingEnabled = false;
  brushContext.drawImage(mosaic, 0, 0, image.naturalWidth, image.naturalHeight);
  brushContext.restore();
  drawing.drawImage(brush, imageBounds.left, imageBounds.top);
}
function textLayout(stroke) {
  const fontSize = stroke.width * BRUSH_SCALE;
  drawing.font = '600 ' + fontSize + 'px system-ui, sans-serif';
  drawing.textBaseline = 'top';
  // Only explicit line breaks split annotations; long lines expand the white canvas.
  const lines = stroke.text.replace(/\r\n?/g, '\n').split('\n');
  const { x, y } = stroke.points[0];
  const lineHeight = fontSize * 1.25;
  const bounds = { left: x, top: y, right: x, bottom: y };
  lines.forEach((line, index) => {
    const metrics = drawing.measureText(line);
    bounds.left = Math.min(bounds.left, x - metrics.actualBoundingBoxLeft - EDGE_PADDING);
    bounds.right = Math.max(bounds.right, x + metrics.actualBoundingBoxRight + EDGE_PADDING);
    bounds.top = Math.min(bounds.top, y + index * lineHeight - metrics.actualBoundingBoxAscent - EDGE_PADDING);
    bounds.bottom = Math.max(bounds.bottom, y + index * lineHeight + metrics.actualBoundingBoxDescent + EDGE_PADDING);
  });
  return { lines, x, y, lineHeight, bounds };
}
function drawText(stroke) {
  if (!stroke.text) return;
  const { lines, x, y, lineHeight } = textLayout(stroke);
  lines.forEach((line, index) => drawing.fillText(line, x, y + index * lineHeight));
}
function drawEllipse(start, end) {
  drawing.beginPath();
  drawing.ellipse((start.x + end.x) / 2, (start.y + end.y) / 2,
    Math.abs(end.x - start.x) / 2, Math.abs(end.y - start.y) / 2, 0, 0, Math.PI * 2);
  drawing.stroke();
}
function drawStroke(stroke) {
  drawing.save();
  drawing.strokeStyle = drawing.fillStyle = stroke.tool === 'eraser' ? '#000' : stroke.color;
  drawing.lineWidth = stroke.width;
  drawing.lineCap = drawing.lineJoin = 'round';
  const start = stroke.points[0];
  const end = stroke.points[stroke.points.length - 1];
  switch (stroke.tool) {
    case 'text': drawText(stroke); break;
    case 'mosaic': drawMosaic(stroke); break;
    case 'eraser':
      drawing.globalCompositeOperation = 'destination-out';
      drawing.lineWidth *= BRUSH_SCALE;
      drawPath(drawing, stroke);
      break;
    case 'rectangle': drawing.strokeRect(start.x, start.y, end.x - start.x, end.y - start.y); break;
    case 'circle': drawEllipse(start, end); break;
    default: drawPath(drawing, stroke);
  }
  drawing.restore();
}
`;
