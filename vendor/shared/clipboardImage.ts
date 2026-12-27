import { downloadBlob } from './remote-chat/views/fileDownloadTarget';

export async function copyBrowserImage(image: string): Promise<void> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    throw new Error('clipboard-unavailable');
  }
  // Start the clipboard write during the user gesture; PNG encoding may finish asynchronously.
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': clipboardPNG(image) })]);
}

async function clipboardPNG(source: string): Promise<Blob> {
  // Remote bytes must come through the hosting client; clipboard actions cannot contact another service.
  if (!canReadBrowserImage(source)) throw new Error('clipboard-image-unavailable');
  const response = await fetch(source, { redirect: 'error' });
  if (!response.ok) throw new Error('clipboard-image-unavailable');
  const blob = await response.blob();
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('clipboard-image-unavailable');
    context.drawImage(bitmap, 0, 0);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => {
      if (result) resolve(result); else reject(new Error('clipboard-image-unavailable'));
    }, 'image/png'));
  } finally { bitmap.close(); }
}
export function canReadBrowserImage(source: string): boolean {
  try {
    const url = new URL(source, location.href);
    return url.protocol === 'data:' || url.protocol === 'blob:' || url.origin === location.origin;
  } catch { return false; }
}

export async function saveBrowserImage(source: string): Promise<void> {
  downloadBlob(await clipboardPNG(source), 'image.png');
}
