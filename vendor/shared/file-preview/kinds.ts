import { checkFilePreviewSize, textPreviewByteLimit } from '../remote-chat/policy';
import type { ConnectionMode } from '../remote-chat/protocol';
import { maxWorkbookBytes, workbookMime } from '../workbooks/format';
import { checkByteLimit, filePreviewKind, PREVIEW_BYTE_LIMIT } from './fileTypes';

export { checkByteLimit, filePreviewKind, PREVIEW_BYTE_LIMIT, type FilePreviewKind } from './fileTypes';

export function previewMimeType(path: string) {
  const extension = path.split('.').at(-1)?.toLowerCase() ?? '';
  const types: Record<string, string> = { svg: 'image/svg+xml', ico: 'image/x-icon', pdf: 'application/pdf',
    xlsx: workbookMime,
    mp3: 'audio/mpeg', wav: 'audio/wav', wave: 'audio/wav', m4a: 'audio/mp4', oga: 'audio/ogg',
    ogg: 'video/ogg', ogv: 'video/ogg', mov: 'video/quicktime', m4v: 'video/mp4' };
  return types[extension] ?? `${filePreviewKind(path) ?? 'application'}/${extension}`;
}
export type PreviewLoader = ((path: string, options: {
  signal: AbortSignal; progress: (received: number, total: number) => void;
}) => Promise<Blob>) & { mode?: ConnectionMode };

export function previewByteLimit(path: string, mode?: ConnectionMode) {
  switch (filePreviewKind(path)) {
    case 'html': return Number.MAX_SAFE_INTEGER;
    case 'pdf': return textPreviewByteLimit(mode);
    case 'workbook': return maxWorkbookBytes;
    default: return PREVIEW_BYTE_LIMIT;
  }
}
export function checkPreviewSize(size: number, path = '', mode?: ConnectionMode) {
  if (filePreviewKind(path) === 'pdf') { checkFilePreviewSize(size, mode); return; }
  checkByteLimit(size, previewByteLimit(path, mode));
}
