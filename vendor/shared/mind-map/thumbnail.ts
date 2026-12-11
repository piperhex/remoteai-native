import type { MapFile } from './model';

const maxEdge = 288;
const imageTypes: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
};

export function previewMime(file: Pick<MapFile, 'mime' | 'name'>) {
  const mime = file.mime.toLowerCase();
  if (mime && mime !== 'application/octet-stream') return Object.values(imageTypes).includes(mime) ? mime : undefined;
  const extension = /\.(jpe?g|png|gif|webp)$/i.exec(file.name)?.[1];
  return extension ? imageTypes[extension.toLowerCase()] : undefined;
}

export function thumbnailSize(width: number, height: number) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
