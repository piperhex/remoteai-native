import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { fromByteArray, toByteArray } from 'base64-js';
import type { LoungeAttachmentManager } from '../lounge/attachmentManager';
import { validMapThumbnail } from '../lounge/attachmentExchange';
import type { LoungeAttachment } from '../lounge/attachments';
import { mapImageMime } from './editorFiles';
import { maxReadableFile, hashPattern, type MapAssets, type MapFile } from './model';

export const digest = (bytes: Uint8Array) => bytesToHex(sha256(bytes));
const prefix = 'mind-map-';
export function peerFile(file: MapFile): LoungeAttachment {
  return { ...file, id: prefix + file.hash, kind: 'file', device: '' };
}

export async function createMapThumbnail(assets: MapAssets, hash: string, bytes: Uint8Array) {
  if (!assets.thumbnails) return null;
  const url = await assets.thumbnails.create(hash, bytes, mapImageMime(bytes));
  if (!validMapThumbnail(url)) return null;
  await assets.thumbnails.write(hash, url).catch(() => {});
  return url;
}

export function bindMapAssets(manager: LoungeAttachmentManager, assets: MapAssets) {
  return manager.bindMapSource(async id => {
    const hash = id.slice(prefix.length);
    if (!id.startsWith(prefix) || !hashPattern.test(hash)) return;
    const bytes = await assets.read(hash);
    if (!bytes) return;
    return { name: hash, size: bytes.length, mime: 'application/octet-stream',
      mapThumbnail: async () => {
        const url = await assets.thumbnails?.read(hash).catch(() => undefined);
        return validMapThumbnail(url) ? url : createMapThumbnail(assets, hash, bytes);
      },
      read: async (offset, length) => fromByteArray(bytes.subarray(offset, offset + length)) };
  });
}
type Transfer = { signal: AbortSignal; progress?: (fraction: number) => void };
export async function receiveMapFile(file: MapFile, assets: MapAssets, manager: LoungeAttachmentManager,
  transfer: AbortSignal | Transfer) {
  const options = 'signal' in transfer ? transfer : { signal: transfer };
  if (options.signal.aborted) throw new Error('client.mindMap.invalid');
  if (file.size > maxReadableFile) throw new Error('client.mindMap.limit');
  const bytes = new Uint8Array(file.size);
  let offset = 0;
  await manager.download(peerFile(file), {
    write: async data => { const chunk = toByteArray(data); bytes.set(chunk, offset); offset += chunk.length; },
    finish: async () => {
      if (options.signal.aborted || offset !== file.size || digest(bytes) !== file.hash) {
        throw new Error('client.mindMap.invalid');
      }
      await assets.write(file.hash, bytes);
      return file.hash;
    },
    abort: async () => {},
  }, options);
  return bytes;
}
