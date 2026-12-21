import { fromByteArray, toByteArray } from 'base64-js';
import { x25519 } from '@noble/curves/ed25519';
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import type { LoungeAttachment } from './attachments';
import type { keyPair } from '../remote-chat/cipher';

export const IMAGE_TARGETS = 64;
export const THUMBNAIL_LIMIT = 12 * 1024;
export const THUMBNAIL_EDGE = 180;
const SEAL_SLICE_MS = 8;
const KEY = /^[0-9a-f]{64}$/;
type Keys = ReturnType<typeof keyPair>;
export interface ImageBinding {
  id: string; sender: string; to?: string; files: LoungeAttachment[];
}
export interface ImagePreviewPacket {
  nonce: string; boxes: Record<string, string>; thumbnails: Record<string, string>;
}
export interface ImageCopyKey {
  id: string;
  key: Uint8Array;
}
export interface LoungeThumbnail { uri: string; width: number; height: number }
export type SealImageBoxes = (request: {
  secret: Uint8Array; root: Uint8Array; nonce: Uint8Array; aad: Uint8Array; targets: string[];
}) => Promise<unknown>;

function context(binding: ImageBinding) {
  const files = binding.files.map(file => [file.id, file.device, file.size, file.mime]);
  return utf8ToBytes(JSON.stringify(['lounge-images-v1', binding.id, binding.sender, binding.to ?? '', files]));
}

function decode(data: unknown, max: number, min = max) {
  if (typeof data !== 'string' || data.length > Math.ceil(max / 3) * 4 || data.length % 4
    || !/^[a-zA-Z0-9+/]+={0,2}$/.test(data)) throw new Error('invalid-preview');
  const bytes = toByteArray(data);
  if (bytes.length < min || bytes.length > max) throw new Error('invalid-preview');
  return bytes;
}

function boxKey(keys: Keys, peer: string, sending: boolean) {
  if (!KEY.test(peer) || keys.publicKey === peer) throw new Error('invalid-peer');
  const pair = sending ? [keys.publicKey, peer] : [peer, keys.publicKey];
  const shared = x25519.getSharedSecret(keys.secret, hexToBytes(peer));
  try { return hkdf(sha256, shared, 'lounge-image-box-v1', pair.join(':'), 32); }
  finally { shared.fill(0); }
}

function crypt(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, input: {
  seal: boolean; data: Uint8Array;
}) {
  try {
    const aead = xchacha20poly1305(key, nonce, aad);
    return input.seal ? aead.encrypt(input.data) : aead.decrypt(input.data);
  } finally { key.fill(0); }
}

function previewKey(root: Uint8Array, id: string) {
  return hkdf(sha256, root, 'lounge-thumbnail-v1', id, 32);
}

/** The temporary original has its own key and opaque lookup ID. Neither derives the preview key. */
export function copyKey(root: Uint8Array, file: string): ImageCopyKey {
  const hex = bytesToHex(hkdf(sha256, root, 'lounge-copy-id-v1', file, 16));
  const id = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  return { id, key: hkdf(sha256, root, 'lounge-original-v1', file, 32) };
}

/** Keep at most one room's worth of wrapping keys on the live group socket.
 * Message roots and nonces are always fresh, even for repeat recipients. */
export class GroupImageKeys {
  private readonly cache = new Map<string, Uint8Array>();

  take(keys: Keys, peer: string) {
    const previous = this.cache.get(peer);
    if (previous) return previous.slice();
    const key = boxKey(keys, peer, true);
    if (this.cache.size >= IMAGE_TARGETS) {
      const oldest = this.cache.keys().next().value!;
      this.cache.get(oldest)!.fill(0);
      this.cache.delete(oldest);
    }
    this.cache.set(peer, key);
    return key.slice();
  }

  clear() {
    for (const key of this.cache.values()) key.fill(0);
    this.cache.clear();
  }
}

interface SealOptions {
  root: Uint8Array; nonce: Uint8Array; targets: string[]; thumbnails: Map<string, Uint8Array>;
  groupKeys?: GroupImageKeys; current?: () => boolean;
  sealImageBoxes?: SealImageBoxes;
}

async function nativeBoxes(request: Parameters<SealImageBoxes>[0], seal?: SealImageBoxes) {
  const boxes: Record<string, string> = {};
  if (!seal || request.targets.length < 2) return boxes;
  try {
    const result = await seal(request);
    if (!result || typeof result !== 'object' || Array.isArray(result)) return boxes;
    for (const peer of request.targets) {
      const box = (result as Record<string, unknown>)[peer];
      if (typeof box === 'string' && /^[a-zA-Z0-9+/]{64}$/.test(box)) boxes[peer] = box;
    }
  } catch { /* Older native modules may not support batch encryption. */ }
  return boxes;
}

async function recipientBoxes(keys: Keys, aad: Uint8Array, options: SealOptions) {
  const { root, nonce } = options;
  const targets = [...new Set(options.targets)].filter(key => KEY.test(key) && key !== keys.publicKey);
  const boxes = await nativeBoxes({ secret: keys.secret, root, nonce, aad, targets }, options.sealImageBoxes);
  let slice = Date.now();
  for (const peer of targets) {
    if (boxes[peer]) continue;
    // Public-key operations for a full room can otherwise monopolise the mobile UI thread.
    if (Date.now() - slice >= SEAL_SLICE_MS) {
      await new Promise(resolve => setTimeout(resolve, 0));
      slice = Date.now();
    }
    if (options.current && !options.current()) return;
    try {
      const key = options.groupKeys?.take(keys, peer) ?? boxKey(keys, peer, true);
      boxes[peer] = fromByteArray(crypt(key, nonce, aad, { seal: true, data: root }));
    } catch { /* An unavailable recipient must not block the rest of the room. */ }
  }
  return boxes;
}

export async function sealPreview(keys: Keys, binding: ImageBinding, options: SealOptions)
  : Promise<ImagePreviewPacket | undefined> {
  const { root, nonce, thumbnails, targets } = options;
  if (targets.length > IMAGE_TARGETS) return;
  const aad = context(binding);
  const boxes = await recipientBoxes(keys, aad, options);
  if (!boxes || !Object.keys(boxes).length || (options.current && !options.current())) return;
  const packet: ImagePreviewPacket = { nonce: fromByteArray(nonce), boxes, thumbnails: {} };
  for (const [id, data] of thumbnails) {
    if (data.length > THUMBNAIL_LIMIT) continue;
    packet.thumbnails[id] = fromByteArray(crypt(previewKey(root, id), nonce, aad, { seal: true, data }));
  }
  return packet;
}

export function openPreview(keys: Keys, binding: ImageBinding, value: unknown, receive: (
  file: LoungeAttachment, root: Uint8Array, thumbnail?: LoungeThumbnail,
) => void) {
  const packet = value as { senderKey?: unknown; nonce?: unknown; box?: unknown; thumbnails?: Record<string, unknown> };
  if (typeof packet?.senderKey !== 'string') return;
  const nonce = decode(packet.nonce, 24);
  const aad = context(binding);
  const box = decode(packet.box, 48);
  const root = crypt(boxKey(keys, packet.senderKey, false), nonce, aad, { seal: false, data: box });
  try {
    for (const file of binding.files) {
      const data = packet.thumbnails?.[file.id];
      const bytes = data && decode(data, THUMBNAIL_LIMIT + 16, 17);
      const jpeg = bytes instanceof Uint8Array &&
        crypt(previewKey(root, file.id), nonce, aad, { seal: false, data: bytes });
      const dimensions = jpeg && boundedJpeg(jpeg);
      receive(file, root, jpeg && dimensions
        ? { ...dimensions, uri: `data:image/jpeg;base64,${fromByteArray(jpeg)}` } : undefined);
    }
  } finally { root.fill(0); }
}

// Never give an unbounded or active payload to a platform image decoder.
export function boundedJpeg(bytes: Uint8Array) {
  if (bytes.length > THUMBNAIL_LIMIT || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 2; i + 9 < bytes.length && bytes[i] === 0xff;) {
    const marker = bytes[i + 1], length = view.getUint16(i + 2);
    if (length < 2 || i + 2 + length > bytes.length) return false;
    if (marker === 0xc0 || marker === 0xc2) {
      const height = view.getUint16(i + 5), width = view.getUint16(i + 7);
      if (length < 8 || !height || !width || Math.max(width, height) > THUMBNAIL_EDGE) return false;
      return { width, height };
    }
    if (marker === 0xda || marker === 0xd9) return false;
    i += 2 + length;
  }
  return false;
}
