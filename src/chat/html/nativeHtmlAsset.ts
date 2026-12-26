import { fromByteArray, toByteArray } from 'base64-js';
import { downloadFile, FILE_CHUNK_BYTES, type FileClient } from '../../../vendor/shared/remote-chat/fileDownload';
import { checkPreviewSize, previewMimeType } from '../../../vendor/shared/file-preview/kinds';

/** Keep the existing authenticated file transfer and cancellation/close behavior on native. */
export async function nativeHtmlAsset(options: {
  client: FileClient; threadId: string; path: string; signal: AbortSignal;
}) {
  let mime = '', offset = 0, base64 = '';
  let bytes: Uint8Array | undefined;
  await downloadFile({ ...options, progress: () => {}, target: async info => {
    checkPreviewSize(info.size);
    mime = info.mimeType && info.mimeType !== 'application/octet-stream' ? info.mimeType : previewMimeType(options.path);
    // A single validated chunk already has the required encoding. Only join and re-encode padded multi-part files.
    if (info.size > FILE_CHUNK_BYTES) bytes = new Uint8Array(info.size);
    return { write: async value => {
      if (!bytes) { base64 = value; return; }
      const chunk = toByteArray(value);
      bytes.set(chunk, offset);
      offset += chunk.length;
    },
      finish: async () => {}, dispose: async () => {} };
  } });
  return { base64: bytes ? fromByteArray(bytes) : base64, mime };
}
