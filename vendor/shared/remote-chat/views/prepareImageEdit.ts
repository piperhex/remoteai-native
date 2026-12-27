import { validateChatImages } from '../attachments';
import { readImageForAnnotation } from './pickChatImages';
import type { ConnectionMode } from '../protocol';
import { loadHostedImage } from '../../platform/hostedImages';

export async function prepareImageEdit(source: string, mode?: ConnectionMode) {
  source = await loadHostedImage(source);
  if (source.startsWith('data:')) {
    try { validateChatImages([source], mode); return source; }
    catch { /* Prepare a compatible editor source below. */ }
  }
  if (!/^(data:image\/|blob:|https?:\/\/)/i.test(source)) throw new Error('Unsupported image');
  const response = await fetch(source, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('Image unavailable');
  const blob = await response.blob();
  return readImageForAnnotation(new File([blob], 'image', { type: blob.type }), mode);
}
