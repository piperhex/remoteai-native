import { utf8ToBytes } from '@noble/hashes/utils';
import { toByteArray } from 'base64-js';
import * as Picker from 'expo-document-picker';
import * as Files from 'expo-file-system';
import { archiveMime, markdownMime, NoteFileError, type MarkdownFile } from '../../vendor/shared/notes/markdownFiles';
import type { NoteFiles } from '../../vendor/shared/notes/useNoteFiles';
import { DownloadCancelled } from '../../vendor/shared/remote-chat/fileDownload';
import { saveExport } from '../downloads/saveExport';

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
  async save(source, data) {
    try {
      if (typeof data === 'string') await saveExport(source, utf8ToBytes(data), markdownMime);
      else await saveExport(source, data, archiveMime);
      return 'saved';
    } catch (error) {
      if (error instanceof DownloadCancelled) return 'cancelled';
      throw error;
    }
  },
};
