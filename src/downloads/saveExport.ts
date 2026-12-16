import { fromByteArray } from 'base64-js';
import { managedExportTarget } from '../chat/fileDownloadTarget';
import { downloadManager } from './manager';
import type { DownloadSource } from './types';

const chunkSize = 192 * 1024;

/** Only publish after the complete file has reached the device. */
export async function saveExport(source: DownloadSource, bytes: Uint8Array, mimeType: string) {
  const target = await managedExportTarget(token => downloadManager.addExport(source, token, bytes.length, mimeType));
  try {
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      await target.write(fromByteArray(bytes.subarray(offset, offset + chunkSize)));
    }
    await target.finish();
  } finally { await target.dispose(); }
}
