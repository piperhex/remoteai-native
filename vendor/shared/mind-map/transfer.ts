import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { fromByteArray, toByteArray } from 'base64-js';
import type { LoungeAttachmentManager } from '../lounge/attachmentManager';
import { maxReadableFile, hashPattern, type MapAssets, type MapFile } from './model';

export const digest = (bytes: Uint8Array) => bytesToHex(sha256(bytes));
const prefix = 'mind-map-';
export function bindMapAssets(manager: LoungeAttachmentManager, assets: MapAssets) {
  return manager.bindMapSource(async id => {
    const hash = id.slice(prefix.length);
    if (!id.startsWith(prefix) || !hashPattern.test(hash)) return;
    const bytes = await assets.read(hash);
    if (!bytes) return;
    return { name: hash, size: bytes.length, mime: 'application/octet-stream',
      read: async (offset, length) => fromByteArray(bytes.subarray(offset, offset + length)) };
  });
}
export async function receiveMapFile(file: MapFile, assets: MapAssets, manager: LoungeAttachmentManager, signal: AbortSignal) {
  if (file.size > maxReadableFile) throw new Error('client.mindMap.limit');
  const bytes = new Uint8Array(file.size);
  let offset = 0;
  await manager.download({ ...file, id: prefix + file.hash, kind: 'file', device: '' }, {
    write: async data => { const chunk = toByteArray(data); bytes.set(chunk, offset); offset += chunk.length; },
    finish: async () => {
      if (offset !== file.size || digest(bytes) !== file.hash) throw new Error('client.mindMap.invalid');
      await assets.write(file.hash, bytes);
      return file.hash;
    },
    abort: async () => {},
  }, { signal });
}
