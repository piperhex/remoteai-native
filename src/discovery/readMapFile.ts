import * as Files from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { toByteArray } from 'base64-js';
import type { DownloadTask } from '../downloads/types';

export const chunkSize = 192 * 1024;

export async function readBytes(uri: string, size: number, signal?: AbortSignal) {
  const bytes = new Uint8Array(size);
  for (let position = 0; position < size; position += chunkSize) {
    const length = Math.min(chunkSize, size - position);
    if (signal?.aborted) throw new Error('client.mindMap.fileError');
    const data = await Files.readAsStringAsync(uri, { encoding: Files.EncodingType.Base64, position, length });
    const chunk = toByteArray(data);
    if (chunk.length !== length) throw new Error('client.mindMap.fileError');
    bytes.set(chunk, position);
  }
  return bytes;
}

export async function readMapDownload({ uri, size }: DownloadTask, signal: AbortSignal) {
  if (signal.aborted || !uri || !/^(content|file):\/\//.test(uri)) throw new Error('client.mindMap.fileError');
  const info = await Files.getInfoAsync(uri);
  if (!info.exists || info.isDirectory || info.size !== size) throw new Error('client.mindMap.fileError');
  if (!uri.startsWith('content://')) return readBytes(uri, size, signal);
  // Expo can copy a MediaStore URI but only supports bounded reads from regular files.
  const local = Files.cacheDirectory + 'read-map-' + randomUUID();
  try {
    await Files.copyAsync({ from: uri, to: local });
    return await readBytes(local, size, signal);
  } finally { await Files.deleteAsync(local, { idempotent: true }); }
}
