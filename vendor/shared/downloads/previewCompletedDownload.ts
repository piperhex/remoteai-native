import { checkPreviewSize, filePreviewKind, PREVIEW_BYTE_LIMIT } from '../file-preview/kinds';
import { fileLanguage } from '../file-preview/workspace/fileLanguages';
import { isDownloadOnlyFile } from '../remote-chat/filePreview';

interface DownloadedDocument { name: string; size: number; mimeType?: string }
const PLAIN_TEXT = /^(?:readme|license)$|\.(?:txt|log|csv|tsv)$/i;

export function downloadedDocument({ name, size, mimeType }: DownloadedDocument) {
  return { name, size, mime: mimeType ?? '' };
}

export function canPreviewCompletedDownload({ name, size, mimeType }: DownloadedDocument,
  mode: import('../remote-chat/protocol').ConnectionMode = 'relay') {
  if (size > PREVIEW_BYTE_LIMIT || isDownloadOnlyFile(name, { mediaPreview: true })) return false;
  try { checkPreviewSize(size, name, mode); } catch { return false; }
  return !!filePreviewKind(name) || !!fileLanguage(name) || PLAIN_TEXT.test(name) || /^text\//i.test(mimeType ?? '')
    || /^application\/(?:json|xml|[\w.+-]+\+(?:json|xml))(?:;|$)/i.test(mimeType ?? '');
}
