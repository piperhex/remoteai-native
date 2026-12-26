import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { fromByteArray, toByteArray } from 'base64-js';
import { Asset } from 'expo-asset';
import { randomUUID } from 'expo-crypto';
import { EncodingType, readAsStringAsync } from 'expo-file-system';
import { legacyPresentationMime, presentationMime } from '../vendor/shared/file-preview/office/format';
import type { ProjectBrowserClient } from '../vendor/shared/project-browser/protocol';
import type { FileClient } from '../vendor/shared/remote-chat/fileDownload';

export const cwd = 'C:/field-review';
const name = 'milestones.pptx';
const path = `${cwd}/${name}`;
const locked = `${cwd}/read-only.pptx`;
let edited: string | undefined;

export async function loadSample(legacy = false) {
  const asset = Asset.fromModule(legacy
    ? require('../vendor/apps/desktop/e2e/fixtures/milestones-legacy.ppt')
    : require('../vendor/apps/desktop/e2e/fixtures/milestones.pptx'));
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('Missing presentation fixture');
  const data = await readAsStringAsync(asset.localUri, { encoding: EncodingType.Base64 });
  return { name: legacy ? 'legacy.ppt' : name, bytes: toByteArray(data) };
}

const handles = new Map<string, Uint8Array>();
export const files: FileClient = {
  open: async (_threadId, target) => {
    const legacy = target.endsWith('.ppt');
    const { bytes } = await loadSample(legacy);
    const id = randomUUID();
    handles.set(id, bytes);
    const mimeType = legacy ? legacyPresentationMime : presentationMime;
    return { id, name: target.split('/').at(-1)!, size: bytes.length, mimeType };
  },
  read: async ({ id, offset, length }) => ({
    offset, data: fromByteArray(handles.get(id)!.subarray(offset, offset + length)),
  }),
  close: async (_thread, id) => { handles.delete(id); },
};

function metadata(target: string, data: string) {
  const bytes = toByteArray(data);
  return { kind: 'presentation' as const, path: target, size: bytes.length,
    revision: bytesToHex(sha256(bytes)), readOnly: target === locked };
}

export const unavailable = async () => { throw new Error('Expected the binary presentation transport'); };

export const device = { deviceId: 'fixture-pc', name: 'Office PC', platform: 'windows', online: true,
  localProxyRunning: false, lastSeenAt: '2026-12-01T12:00:00Z', capabilities: [] };

export async function projectDirectory() {
  const source = (await loadSample()).bytes;
  return { directory: cwd, parent: null, truncated: false,
    entries: [path, locked].map(file => ({ name: file.split('/').at(-1)!, directory: false, path: file,
      modified: 1796126400, size: file === path && edited ? toByteArray(edited).length : source.length })) };
}

/** Reopen saved edits through the normal file service. Keep the read-only sample pristine. */
export const project: ProjectBrowserClient = {
  previewMode: 'direct',
  list: projectDirectory,
  read: async target => {
    if (target.path !== path && target.path !== locked) return unavailable();
    const data = target.path === path && edited ? edited : fromByteArray((await loadSample()).bytes);
    if (target.path === path) edited = data;
    return { ...metadata(target.path, data), presentationData: data };
  },
  savePresentation: async target => {
    if (target.path !== path || !edited || target.revision !== metadata(path, edited).revision) {
      throw new Error('conflict');
    }
    edited = target.presentationData;
    return metadata(path, edited);
  },
  save: unavailable,
  mutate: unavailable,
};
