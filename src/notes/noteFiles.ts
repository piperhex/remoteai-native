import { utf8ToBytes } from '@noble/hashes/utils';
import { fromByteArray, toByteArray } from 'base64-js';
import * as Picker from 'expo-document-picker';
import * as Files from 'expo-file-system';
import { markdownMime, NoteFileError, type MarkdownFile } from '../../vendor/shared/notes/markdownFiles';
import type { NoteFiles } from '../../vendor/shared/notes/useNoteFiles';
import { DownloadCancelled } from '../../vendor/shared/remote-chat/fileDownload';
import { nativeDownloadTarget } from '../chat/fileDownloadTarget';

const chunkSize = 192 * 1024;

async function pickedFile({ name, uri }: Picker.DocumentPickerAsset): Promise<MarkdownFile> {
  const info = await Files.getInfoAsync(uri);
  if (!info.exists || info.isDirectory) throw new NoteFileError('importFailed');
  return { name, size: info.size,
    read: async () => toByteArray(await Files.readAsStringAsync(uri, { encoding: Files.EncodingType.Base64 })) };
}

export const nativeNoteFiles: NoteFiles = {
  async pick() {
    // Some file providers advertise .md as application/octet-stream. Check the filename after picking.
    const result = await Picker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true });
    return result.canceled ? [] : Promise.all(result.assets.map(pickedFile));
  },
  async save(name, markdown) {
    const bytes = utf8ToBytes(markdown);
    const info = { id: name, name, size: bytes.length, mimeType: markdownMime };
    const target = await nativeDownloadTarget(info).catch(error => {
      if (error instanceof DownloadCancelled) return;
      throw error;
    });
    if (!target) return 'cancelled';
    try {
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        await target.write(fromByteArray(bytes.subarray(offset, offset + chunkSize)));
      }
      await target.finish();
      return 'saved';
    } finally { await target.dispose(); }
  },
};
