import type { LibraryTree } from '../library/tree';
import { resources } from '@remoteai/i18n/client';
import { interpolate } from '@remoteai/i18n';
import { utf8ToBytes } from '@noble/hashes/utils';
import { DEFAULT_MAP_LIMITS, MIND_MAP_FIELDS, type MindMapLimits } from '../chat/mindMapLimits';

export const MiB = 1024 * 1024;
export const maxReadableFile = MIND_MAP_FIELDS.mindMapAttachmentMaxMiB.max * MiB;
const textLimit = 16 * 1024;
export const hashPattern = /^[a-f0-9]{64}$/;
export interface MapFile { hash: string; name: string; size: number; mime: string }
export interface MapTopic {
  id: string; topic: string; expanded?: boolean; direction?: number; files?: MapFile[]; children?: MapTopic[];
}
export interface MapUpdate {
  revision: number; device: string; document?: MapTopic; have?: string[];
  fileId?: string; name?: string; deleted?: boolean;
}
export interface MapSync {
  exchange(input: MapUpdate): Promise<MapReply>;
  listFiles?(): Promise<unknown>;
  putTree?(tree: LibraryTree): Promise<unknown>;
  loadLimits(signal: AbortSignal): Promise<unknown>;
}
export interface MapReply {
  revision: number; document: MapTopic | null; conflict: boolean; replicas: Record<string, string[]>;
  name?: string; modified?: number; deleted?: boolean;
}
export interface MapAssets {
  read(hash: string): Promise<Uint8Array | undefined>;
  has(hash: string): Promise<boolean>;
  write(hash: string, bytes: Uint8Array): Promise<void>;
  thumbnails?: {
    create(hash: string, bytes: Uint8Array, mime: string): Promise<string | null>;
    read(hash: string): Promise<string | undefined>;
    write(hash: string, url: string): Promise<void>;
  };
}
const invalid = () => new Error('client.mindMap.invalid');
function fileRecord(file: MapFile): MapFile {
  if (!file || typeof file.hash !== 'string' || !hashPattern.test(file.hash) ||
    typeof file.name !== 'string' || !file.name ||
    /[/\\\x00-\x1f]/.test(file.name) || file.name.length > 255 || !Number.isSafeInteger(file.size) ||
    file.size < 0 || file.size > maxReadableFile || typeof file.mime !== 'string' ||
    file.mime.length > 128 || /[\x00-\x1f]/.test(file.mime)) throw invalid();
  return { hash: file.hash, name: file.name, size: file.size, mime: file.mime };
}
// Whitelist the fields supplied to Mind Elixir. Rich HTML, links and remote image URLs never enter the renderer.
export function cleanTree(input: MapTopic): MapTopic {
  const ids = new Set<string>();
  function visit(node: MapTopic, depth: number): MapTopic {
    if (!node || typeof node.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(node.id) ||
      ids.has(node.id) || ids.size >= MIND_MAP_FIELDS.mindMapNodeLimit.max || depth > 64 ||
      typeof node.topic !== 'string' ||
      node.topic.length > textLimit || (node.children && !Array.isArray(node.children)) ||
      (node.files && !Array.isArray(node.files))) throw invalid();
    ids.add(node.id);
    return { id: node.id, topic: node.topic, ...(node.expanded === false && { expanded: false }),
      ...((node.direction === 0 || node.direction === 1) && { direction: node.direction }),
      ...(node.files?.length && { files: node.files.map(fileRecord) }),
      ...(node.children?.length && { children: node.children.map(child => visit(child, depth + 1)) }) };
  }
  return visit(input, 0);
}
export function topics(root: MapTopic): MapTopic[] { return [root, ...(root.children || []).flatMap(topics)]; }
export function mapFiles(root: MapTopic) {
  return new Map(topics(root).flatMap(topic => (topic.files || []).map(file => [file.hash, file] as const)));
}
/** Keep valid local work available when the whole document exceeds the sync service's UTF-8 limits. */
export function fitsMapRequest(request: MapUpdate, limits: MindMapLimits = DEFAULT_MAP_LIMITS) {
  if ((request.have?.length ?? 0) > limits.mindMapAttachmentLimit) return false;
  if (utf8ToBytes(JSON.stringify(request)).length > limits.mindMapRequestMaxKiB * 1024) return false;
  if (!request.document) return true;
  const nodes = topics(request.document);
  if (nodes.length > limits.mindMapNodeLimit || mapFiles(request.document).size > limits.mindMapAttachmentLimit) {
    return false;
  }
  const maxSize = limits.mindMapAttachmentMaxMiB * MiB;
  return nodes.every(node => utf8ToBytes(node.topic).length <= textLimit &&
    node.files?.every(file => file.size <= maxSize && utf8ToBytes(file.mime).length <= 128) !== false);
}
const prefix = 'client.mindMap.';
export const labelKeys = Object.keys(resources.zh).filter(key => key.startsWith(prefix));
export function editorLabels(t: (value: string) => string, limits = DEFAULT_MAP_LIMITS) {
  return { ...Object.fromEntries(labelKeys.map(key => [key.slice(prefix.length), t(key)])),
    exported: t('client.downloads.addedToDownloads'), downloadsFull: t('client.downloads.browser.limit'),
    limit: interpolate(t('client.mindMap.limit'), { size: limits.mindMapAttachmentMaxMiB }),
    attachmentLimit: interpolate(t('client.mindMap.attachmentLimit'), { count: limits.mindMapAttachmentLimit }),
    viewImage: t('client.shared.viewImage'), removeImage: t('client.lounge.removeImage'),
    back: t('client.discovery.back') };
}
