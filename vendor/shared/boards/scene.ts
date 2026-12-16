/** A board is one self-contained Excalidraw scene. It never uses URLs to retrieve its files. */
export const emptyScene = JSON.stringify({
  type: 'excalidraw', version: 2, elements: [], appState: { viewBackgroundColor: '#ffffff' }, files: {},
});

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const kinds = new Set(['rectangle', 'diamond', 'ellipse', 'text', 'arrow', 'line', 'freedraw',
  'image', 'frame', 'magicframe', 'embeddable', 'iframe']);
const point = (value: unknown) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);

function imageFile(id: string, file: unknown) {
  if (!object(file) || file.id !== id || typeof file.dataURL !== 'string') return false;
  return /^data:image\/(?:png|jpeg|webp|gif|svg\+xml|avif|bmp|x-icon|jfif)(?:;[^,]*)?,/i.test(file.dataURL);
}

function validElements(elements: unknown[], files: Record<string, unknown>) {
  const ids = new Set<string>();
  for (const element of elements) {
    if (!object(element) || typeof element.type !== 'string' || !kinds.has(element.type)
      || typeof element.id !== 'string'
      || !element.id || ids.has(element.id)) return false;
    if (![element.x, element.y, element.width, element.height].every(Number.isFinite)) return false;
    if ((element.type === 'arrow' || element.type === 'line' || element.type === 'freedraw')
      && (!Array.isArray(element.points) || !element.points.length || !element.points.every(point))) return false;
    if (element.type === 'image' && !element.isDeleted
      && (typeof element.fileId !== 'string' || !Object.prototype.hasOwnProperty.call(files, element.fileId))) return false;
    if (element.type === 'text' && typeof element.text !== 'string') return false;
    ids.add(element.id);
  }
  return true;
}

export function isBoardScene(scene: string) {
  try {
    const data: unknown = JSON.parse(scene);
    if (!object(data) || data.type !== 'excalidraw' || data.version !== 2 || !object(data.appState)
      || (data.appState.viewBackgroundColor !== undefined && typeof data.appState.viewBackgroundColor !== 'string')
      || !object(data.files) || !Array.isArray(data.elements)) return false;
    return Object.entries(data.files).every(([id, file]) => imageFile(id, file))
      && validElements(data.elements, data.files);
  } catch { return false; }
}
