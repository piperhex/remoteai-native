import * as Picker from 'expo-document-picker';
import * as Files from 'expo-file-system';
import { toByteArray } from 'base64-js';
import { workbookExport, workbookMime, type WorkbookFiles } from '../../vendor/shared/workbooks/model';
import { saveExport } from '../downloads/saveExport';
import { DownloadCancelled } from '../../vendor/shared/remote-chat/fileDownload';

export function nativeWorkbookFiles(owner: string): WorkbookFiles {
  return {
    async pick() {
      const selection = await Picker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (selection.canceled) return;
      const { name, uri } = selection.assets[0];
      const info = await Files.getInfoAsync(uri);
      if (!info.exists || info.isDirectory) throw new Error('importFailed');
      return { name, size: info.size,
        read: async () => toByteArray(await Files.readAsStringAsync(uri, { encoding: Files.EncodingType.Base64 })) };
    },
    async save(name, bytes) {
      try { await saveExport(workbookExport(owner, name), bytes, workbookMime); }
      catch (error) {
        if (error instanceof DownloadCancelled) return 'cancelled';
        throw error;
      }
    },
  };
}
