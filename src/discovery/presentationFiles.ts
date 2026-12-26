import * as Picker from 'expo-document-picker';
import * as Files from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { fromByteArray, toByteArray } from 'base64-js';
import { presentationMime } from '../../vendor/shared/file-preview/office/format';
import { checkPresentationCopy, copyFilename, presentationIssue } from '../../vendor/shared/presentation/files';
import { presentationChunkBytes as chunkSize } from '../../vendor/shared/presentation/nativeProtocol';
import { DownloadCancelled, validateChunk } from '../../vendor/shared/remote-chat/fileDownload';
import { nativeDownloadTarget } from '../chat/fileDownloadTarget';

export async function pickPresentation() {
  // Android providers can advertise either extension as application/octet-stream.
  const selection = await Picker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (selection.canceled) return;
  const { name, uri } = selection.assets[0];
  try {
    const info = await Files.getInfoAsync(uri);
    if (!info.exists || info.isDirectory) throw new Error('client.presentations.invalid');
    const size = info.size;
    const issue = presentationIssue({ name, size });
    if (issue) throw new Error(issue);
    const bytes = new Uint8Array(size);
    for (let offset = 0; offset < size; offset += chunkSize) {
      const length = Math.min(chunkSize, size - offset);
      const data = await Files.readAsStringAsync(uri, { encoding: Files.EncodingType.Base64, position: offset, length });
      validateChunk({ data, offset }, offset, length);
      bytes.set(toByteArray(data), offset);
    }
    return { name, bytes };
  } finally {
    if (Files.cacheDirectory && uri.startsWith(Files.cacheDirectory)) {
      await Files.deleteAsync(uri, { idempotent: true });
    }
  }
}

export async function savePresentationCopy(name: string, bytes: Uint8Array) {
  checkPresentationCopy(bytes);
  try {
    const target = await openPresentationCopy(name, bytes.length);
    try {
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        await target.write(fromByteArray(bytes.subarray(offset, offset + chunkSize)));
      }
      await target.finish();
      return true;
    } finally { await target.dispose(); }
  } catch (error) {
    if (error instanceof DownloadCancelled) return false;
    throw error;
  }
}

export function openPresentationCopy(name: string, size: number) {
  return nativeDownloadTarget({ id: randomUUID(), size, name: copyFilename(name), mimeType: presentationMime });
}
