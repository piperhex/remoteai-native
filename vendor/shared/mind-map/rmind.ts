import { sha256 } from '@noble/hashes/sha256';
import { utf8ToBytes } from '@noble/hashes/utils';
import { MIND_MAP_FIELDS } from '../chat/mindMapLimits';
import { decodeChatUtf8 } from '../remote-chat/utf8';
import type { MapController } from './controller';
import { exchangeFileLimit, safeMapTitle, type ExportFile } from './editorFiles';
import { validMapName } from './library';
import { MiB, topics, type MapAssets, type MapFile, type MapTopic } from './model';
import { previewMime } from './thumbnail';
import { digest, receiveMapFile } from './transfer';
import { decodeBook, encodeBook, type MapBook } from './workbook';

// RMIND v1: magic, version, big-endian manifest length, SHA-256 of the UTF-8 manifest,
// then the manifest and one original per distinct SHA-256 in ascending hash order.
const magic = utf8ToBytes('RMIND');
const version = 1;
const sizeOffset = magic.length + 1;
const hashOffset = sizeOffset + Uint32Array.BYTES_PER_ELEMENT;
const headerSize = hashOffset + sha256.outputLen;
const maxManifest = 8 * MiB;
export const maxRmindBytes = 128 * MiB;
export const mapFileTypes = '.rmind,.xmind';
export const mapFilePattern = /\.(rmind|xmind)$/i;
const invalid = () => new Error('client.mindMap.importFailed');
const tooLarge = () => new Error('client.mindMap.mapFileTooLarge');

export interface MapArchive {
  name: string;
  active: string;
  tree: MapTopic;
  assets: Map<string, Uint8Array>;
}

export function mapFileLimit(name: string) {
  const extension = mapFilePattern.exec(name)?.[1].toLowerCase();
  if (!extension) throw new Error('client.mindMap.mapFileType');
  return extension === 'rmind' ? maxRmindBytes : exchangeFileLimit;
}

export function checkMapFile(name: string, size: number) {
  if (size > mapFileLimit(name)) throw tooLarge();
  if (!Number.isSafeInteger(size) || size <= 0) throw invalid();
}

export function bookForFile(tree: MapTopic): MapBook {
  return decodeBook(tree) ?? { sheets: [{
    name: '', layout: 'both', root: tree, canvas: {}, marks: [], arrows: [], groups: [],
  }] };
}

/** Share all sheets as readable JSON without resolving linked originals or including private sync state. */
export function mapReferenceFile(tree: MapTopic, name: string) {
  return { name: safeMapTitle(name) + '.json', bytes: JSON.stringify(bookForFile(tree)) };
}

function originals(tree: MapTopic) {
  const files = new Map<string, MapFile>();
  for (const node of topics(tree)) {
    for (const file of node.files ?? []) {
      if (file.name === '.' || file.name === '..') throw invalid();
      const previous = files.get(file.hash);
      if (previous && previous.size !== file.size) throw invalid();
      files.set(file.hash, file);
    }
  }
  if (files.size > MIND_MAP_FIELDS.mindMapAttachmentLimit.max) throw tooLarge();
  return [...files.keys()].sort().map(hash => files.get(hash)!);
}

function manifestBytes(controller: MapController, name: string) {
  const { sheets } = bookForFile(controller.tree);
  const selected = controller.file.active;
  const active = sheets.find(sheet => sheet.root.id === selected)?.root.id ?? sheets[0].root.id;
  // Only portable data belongs here. Exclude account identity, revision, peers, paths and caches.
  const manifest = utf8ToBytes(JSON.stringify({ name, active, sheets }));
  if (manifest.length > maxManifest) throw tooLarge();
  return manifest;
}

async function original(controller: MapController, file: MapFile, signal: AbortSignal) {
  const { assets, peers } = controller.options;
  try {
    let bytes = await assets.read(file.hash);
    if (!bytes && !signal.aborted && file.size <= controller.fileLimit) {
      // Share an in-flight image request with the viewer and give it priority over thumbnail loading.
      bytes = previewMime(file) ? (await controller.images.original(file, { signal })).bytes
        : await receiveMapFile(file, assets, peers, signal);
    }
    if (!bytes || bytes.length !== file.size || digest(bytes) !== file.hash) throw invalid();
    return bytes;
  } catch { throw new Error('client.mindMap.missingOriginals'); }
}

/** Export a single immutable snapshot, even when another edit is made during a peer download. */
export async function exportRmind(controller: MapController, fallback: string, signal: AbortSignal): Promise<ExportFile> {
  if (controller.state.status === 'saveError') throw new Error('client.mindMap.unsavedMap');
  const name = validMapName(controller.file.name) ? controller.file.name : fallback;
  const manifest = manifestBytes(controller, name);
  const files = originals(controller.tree);
  const length = files.reduce((size, file) => size + file.size, headerSize + manifest.length);
  if (length > maxRmindBytes) throw tooLarge();
  const bytes = new Uint8Array(length);
  bytes.set(magic);
  bytes[magic.length] = version;
  new DataView(bytes.buffer).setUint32(sizeOffset, manifest.length);
  bytes.set(sha256(manifest), hashOffset);
  bytes.set(manifest, headerSize);
  let offset = headerSize + manifest.length;
  for (const file of files) {
    if (signal.aborted) throw invalid();
    bytes.set(await original(controller, file, signal), offset);
    offset += file.size;
  }
  return { name: safeMapTitle(name) + '.rmind', mime: 'application/vnd.remoteai.rmind', bytes };
}

function readManifest(bytes: Uint8Array) {
  if (bytes.length < headerSize || magic.some((byte, i) => byte !== bytes[i])) throw invalid();
  if (bytes[magic.length] !== version) throw new Error('client.mindMap.rmindVersion');
  const size = new DataView(bytes.buffer, bytes.byteOffset, headerSize).getUint32(sizeOffset);
  if (!size || size > maxManifest || headerSize + size > bytes.length) throw invalid();
  const manifest = bytes.subarray(headerSize, headerSize + size);
  if (sha256(manifest).some((byte, i) => byte !== bytes[hashOffset + i])) throw invalid();
  const input: unknown = JSON.parse(decodeChatUtf8(manifest));
  if (!input || typeof input !== 'object' || !('name' in input) || !validMapName(input.name)
    || !('active' in input) || typeof input.active !== 'string') throw invalid();
  const tree = encodeBook(input, input.active);
  return { name: input.name, active: input.active, tree, offset: headerSize + size };
}

/** Check every referenced original before writing even one attachment or creating a map. */
export function importRmind(bytes: Uint8Array): MapArchive {
  if (bytes.length > maxRmindBytes) throw tooLarge();
  const { name, active, tree, offset } = readManifest(bytes);
  const assets = new Map<string, Uint8Array>();
  let start = offset;
  for (const file of originals(tree)) {
    const end = start + file.size;
    if (end > bytes.length) throw invalid();
    const data = bytes.subarray(start, end);
    if (digest(data) !== file.hash) throw invalid();
    assets.set(file.hash, data);
    start = end;
  }
  if (start !== bytes.length) throw invalid();
  return { name, active, tree, assets };
}

export async function storeOriginals(archive: MapArchive, store: MapAssets, signal: AbortSignal) {
  for (const [hash, bytes] of archive.assets) {
    if (signal.aborted) throw invalid();
    // IndexedDB clones the entire backing buffer of a typed array, including unrelated attachments.
    try {
      if (!await store.has(hash) && !signal.aborted) await store.write(hash, bytes.slice());
    } catch { throw new Error('client.mindMap.fileError'); }
  }
}
