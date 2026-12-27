import { Buffer } from 'buffer';
import { setStringAsync } from 'expo-clipboard';
import { randomUUID } from 'expo-crypto';
import * as Picker from 'expo-document-picker';
import * as Files from 'expo-file-system';
import type { DeviceActions } from '../../../vendor/shared/git/native/protocol';
import type { DownloadClient } from '../../../vendor/shared/remote-chat/downloads';
import { nativeDownloadTarget } from '../fileDownloadTarget';
import { saveGitPatch } from '../../downloads/gitPatch';

const MAX_PATCH_BYTES = 2 * 1024 * 1024;
const BLOCK_BYTES = 192 * 1024;

async function savePatch(text: string) {
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length > MAX_PATCH_BYTES) throw new Error('client.gitExtras.tooLarge');
  try {
    const target = await nativeDownloadTarget({
      id: randomUUID(), name: 'changes.patch', size: bytes.length, mimeType: 'text/x-patch',
    });
    try {
      for (let offset = 0; offset < bytes.length; offset += BLOCK_BYTES) {
        await target.write(bytes.subarray(offset, offset + BLOCK_BYTES).toString('base64'));
      }
      await target.finish();
    } finally { await target.dispose(); }
  } catch {
    throw new Error('client.downloads.couldNotSaveTheFileCheckAvailableSpaceAndStorage');
  }
}

async function loadPatch() {
  const picked = await Picker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (picked.canceled) return null;
  const { uri } = picked.assets[0];
  try {
    const info = await Files.getInfoAsync(uri);
    if (!info.exists || info.isDirectory || info.size > MAX_PATCH_BYTES) throw new Error('client.gitExtras.tooLarge');
    const data = await Files.readAsStringAsync(uri, { encoding: Files.EncodingType.Base64 });
    const bytes = Buffer.from(data, 'base64');
    const result = bytes.toString('utf8');
    if (bytes.length !== info.size || result.includes('\0') || !Buffer.from(result, 'utf8').equals(bytes)) {
      throw new Error('client.gitExtras.patchInvalid');
    }
    return result;
  } finally {
    if (Files.cacheDirectory && uri.startsWith(Files.cacheDirectory)) {
      await Files.deleteAsync(uri, { idempotent: true });
    }
  }
}

export function gitDeviceActions(downloads?: DownloadClient): DeviceActions {
  return {
    copy: async text => {
      if (!await setStringAsync(text)) throw new Error('client.gitExtras.copyFailed');
    },
    loadPatch,
    savePatch,
    downloadPatch: async (cwd, hash) => {
      if (!downloads) throw new Error('client.git.connectToTheComputerToCreateAPatch');
      await saveGitPatch(downloads, cwd, hash);
    },
  };
}
