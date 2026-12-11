export const fileLimit = 16 * 1024 * 1024;
export const hashPattern = /^[a-f0-9]{64}$/;
export interface MapFile { hash: string; name: string; size: number; mime: string }
export interface MapTopic {
  id: string; topic: string; expanded?: boolean; direction?: number; files?: MapFile[]; children?: MapTopic[];
}
export interface MapUpdate { revision: number; device: string; document?: MapTopic; have?: string[] }
export interface MapReply {
  revision: number; document: MapTopic | null; conflict: boolean; replicas: Record<string, string[]>;
}
export interface MapAssets {
  read(hash: string): Promise<Uint8Array | undefined>;
  has(hash: string): Promise<boolean>;
  write(hash: string, bytes: Uint8Array): Promise<void>;
}
const invalid = () => new Error('client.mindMap.invalid');
function fileRecord(file: MapFile): MapFile {
  if (!file || !hashPattern.test(file.hash) || typeof file.name !== 'string' || !file.name ||
    /[/\\\x00-\x1f]/.test(file.name) || file.name.length > 255 || !Number.isSafeInteger(file.size) ||
    file.size < 0 || file.size > fileLimit || typeof file.mime !== 'string' || file.mime.length > 128) throw invalid();
  return { hash: file.hash, name: file.name, size: file.size, mime: file.mime };
}
// Whitelist the fields supplied to Mind Elixir. Rich HTML, links and remote image URLs never enter the renderer.
export function cleanTree(input: MapTopic): MapTopic {
  const ids = new Set<string>();
  function visit(node: MapTopic, depth: number): MapTopic {
    if (!node || typeof node.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(node.id) ||
      ids.has(node.id) || ids.size >= 4000 || depth > 64 || typeof node.topic !== 'string' ||
      node.topic.length > 16384) throw invalid();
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
export const labelKeys = ['title','topic','add','edit','remove','attach','sync','fit','local','synced','syncing',
  'pending','storage','missing','available','holders','limit','conflict','keep','accept','invalid'] as const;
export function editorLabels(t: (value: string) => string) {
  return { ...Object.fromEntries(labelKeys.map(key => [key,t('client.mindMap.' + key)])), back: t('client.discovery.back') };
}
