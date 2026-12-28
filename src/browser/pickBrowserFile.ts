import * as Picker from 'expo-document-picker';
import * as Files from 'expo-file-system';
import { canPreviewCompletedDownload } from '../../vendor/shared/downloads/previewCompletedDownload';
import { isPresentation } from '../../vendor/shared/file-preview/office/format';
import { presentationIssue } from '../../vendor/shared/presentation/files';
import { readBytes } from '../discovery/readMapFile';

export interface BrowserFileContent { name: string; mime: string; bytes: Uint8Array }

/** The address supplies a display name only. Read and release the copy granted by the system picker. */
export async function pickBrowserFile(name: string, signal: AbortSignal) {
  const result = await Picker.getDocumentAsync({ multiple: false, copyToCacheDirectory: true });
  if (result.canceled) return;
  const { uri, name: picked, mimeType } = result.assets[0];
  if (!Files.cacheDirectory || !uri.startsWith(Files.cacheDirectory)) return 'unavailable';
  try {
    if (signal.aborted) return;
    if (picked !== name) return 'mismatch';
    const info = await Files.getInfoAsync(uri);
    if (!info.exists || info.isDirectory || !Number.isSafeInteger(info.size) || info.size < 0) return 'unavailable';
    const size = info.size;
    const supported = isPresentation(name) ? !presentationIssue({ name, size })
      : canPreviewCompletedDownload({ name, size, mimeType }, 'direct');
    if (!supported) return 'unavailable';
    const bytes = await readBytes(uri, size, signal);
    return { name, mime: mimeType ?? '', bytes };
  } finally {
    await Files.deleteAsync(uri, { idempotent: true });
  }
}
