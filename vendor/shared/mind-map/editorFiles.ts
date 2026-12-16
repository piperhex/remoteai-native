import { fromByteArray, toByteArray } from 'base64-js';
import type { MapController } from './controller';
import { MiB } from './model';
import { DEFAULT_MAP_LIMITS } from '../chat/mindMapLimits';
import { imageMime } from '../remote-chat/imageDataUrl';

export type PickKind = 'file' | 'image' | 'audio' | 'xmind';
export interface ExportFile { name: string; mime: string; bytes: Uint8Array }
export interface PickRequest { id: string; kind: PickKind }
export type SendEditor = (message: Record<string, unknown>) => void;

export const pickerTypes = { file: '*/*', image: 'image/*', audio: 'audio/*', xmind: '*/*' };

// Archive imports and generated exports are independent of peer attachment limits.
export const exchangeFileLimit = 16 * MiB;
export function checkPickedSize(kind: PickKind, size: number, limit: number) {
  if (kind === 'xmind') {
    if (size > exchangeFileLimit) throw new Error('client.mindMap.importFailed');
    return;
  }
  if (size > limit) throw new Error('client.mindMap.limit');
}

export async function loadPickedFile(
  controller: MapController, request: PickRequest, file: ExportFile, send: SendEditor,
) {
  checkPickedSize(request.kind, file.bytes.length, controller.fileLimit);
  if (request.kind === 'xmind') {
    send({ type: 'xmind', data: fromByteArray(file.bytes) });
    return;
  }
  const { name, mime, bytes } = file;
  await controller.attach(request.id, { name, mime, size: bytes.length }, bytes);
}

const formats = { xmind: 'application/vnd.xmind.workbook', md: 'text/markdown', png: 'image/png' };

export function fileBytes(data: unknown, fileLimit = exchangeFileLimit) {
  if (typeof data === 'string' && data.length > Math.ceil(fileLimit / 3) * 4) throw new Error('client.mindMap.limit');
  if (typeof data !== 'string' ||
    !data.length || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Error('client.mindMap.invalid');
  const bytes = toByteArray(data);
  if (bytes.length > fileLimit) throw new Error('client.mindMap.limit');
  return bytes;
}

export function mapImageMime(bytes: Uint8Array) {
  const mime = imageMime(String.fromCharCode(...bytes.subarray(0, 12)));
  if (!mime) throw new Error('client.mindMap.invalid');
  return mime;
}

// Use the file signature instead of trusting a filename or MIME from a paste or drop event.
export function pastedImage(data: unknown, limit = DEFAULT_MAP_LIMITS.mindMapAttachmentMaxMiB * MiB): ExportFile {
  const bytes = fileBytes(data, limit);
  const mime = mapImageMime(bytes);
  return { name: 'Image-' + Date.now() + '.' + mime.slice('image/'.length), mime, bytes };
}

export function safeMapTitle(title: unknown) {
  const base = typeof title === 'string' ? title.slice(0, 60).replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').trim() : '';
  return base && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base) ? base : 'MindMap';
}

// A sandbox message cannot choose an arbitrary filename, extension, MIME type or destination.
export function exportedFile(message: Record<string, unknown>): ExportFile {
  const { format, data, title } = message;
  if (format !== 'xmind' && format !== 'md' && format !== 'png') throw new Error('client.mindMap.invalid');
  const bytes = fileBytes(data);
  const name = safeMapTitle(title) + '.' + format;
  return { name, mime: formats[format], bytes };
}
