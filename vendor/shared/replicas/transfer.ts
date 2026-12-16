import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { fromByteArray, toByteArray } from 'base64-js';
import { ATTACHMENT_CHUNK_BYTES } from '../lounge/attachments';
import { decodeChatUtf8 } from '../remote-chat/utf8';
import { maxReplicaBytes, uuid, type ReplicaChange, type ReplicaCopy, type ReplicaEntry,
  type ReplicaFormat, type ReplicaOptions, type ReplicaSource, type ReplicaStore } from './model';

const headerLength = 4;
const saltLength = 36;

const payload = <Body>(copy: ReplicaCopy<Body>, format: ReplicaFormat<Body>) =>
  utf8ToBytes(copy.salt + format.serialize(copy));
const digest = (bytes: Uint8Array) => bytesToHex(sha256(bytes));

// Explicit projection is the only boundary to directory APIs. Never derive titles from body text.
export function directoryChange<Body>(copy: ReplicaCopy<Body>, format: ReplicaFormat<Body>): ReplicaChange {
  const { revision, title, deleted } = copy;
  const versionKey = deleted ? '' : digest(payload(copy, format));
  return { revision, title: deleted ? '' : title, versionKey, deleted };
}

export function fitsTransfer<Body>(copy: ReplicaCopy<Body>, format: ReplicaFormat<Body>) {
  if (copy.deleted) return true;
  const text = format.serialize(copy);
  // Three bytes per UTF-16 code unit is an upper bound. Avoid encoding on every edit.
  return text.length * 3 <= maxReplicaBytes
    || (text.length <= maxReplicaBytes && utf8ToBytes(text).length <= maxReplicaBytes);
}

export function replicaSource<Body>(store: ReplicaStore<Body>, format: ReplicaFormat<Body>): ReplicaSource {
  return async id => {
    const match = format.idPattern.exec(id);
    if (!match) return;
    const record = await store.read(match[1]);
    if (!record || record.id !== match[1] || record.remote?.deleted || record.draft?.deleted
      || record.outgoing?.copy.deleted) return;
    for (const copy of [record.outgoing?.copy, record.copy]) {
      if (!copy || copy.deleted || !uuid.test(copy.salt)) continue;
      const bytes = payload(copy, format);
      if (bytes.length > maxReplicaBytes + saltLength || digest(bytes) !== match[2]) continue;
      const data = new Uint8Array(headerLength + bytes.length);
      new DataView(data.buffer).setUint32(0, bytes.length);
      data.set(bytes, headerLength);
      return { name: id, mime: 'application/octet-stream', size: data.length,
        read: async (start, length) => fromByteArray(data.subarray(start, start + length)) };
    }
  };
}

type Reader = Awaited<ReturnType<ReplicaOptions<unknown>['peers']['openReader']>>;
async function readPayload(reader: Reader, signal: AbortSignal, invalid: string) {
  const header = toByteArray(await reader.read(0, headerLength));
  if (header.length !== headerLength) throw new Error(invalid);
  const length = new DataView(header.buffer, header.byteOffset, header.length).getUint32(0);
  if (length < saltLength || length > maxReplicaBytes + saltLength) throw new Error(invalid);
  const bytes = new Uint8Array(length);
  for (let offset = 0; offset < length; offset += ATTACHMENT_CHUNK_BYTES) {
    if (signal.aborted) throw new Error(invalid);
    const size = Math.min(length - offset, ATTACHMENT_CHUNK_BYTES);
    const chunk = toByteArray(await reader.read(headerLength + offset, size));
    if (chunk.length !== size) throw new Error(invalid);
    bytes.set(chunk, offset);
  }
  return bytes;
}

export async function receiveReplica<Body>(entry: ReplicaEntry, options: ReplicaOptions<Body>,
  signal: AbortSignal, format: ReplicaFormat<Body>): Promise<ReplicaCopy<Body>> {
  const { invalid, versionId } = format;
  const id = versionId(entry.id, entry.versionKey);
  if (entry.deleted || signal.aborted || !format.idPattern.test(id)) throw new Error(invalid);
  const reader = await options.peers.openReader({
    kind: 'file', id, device: '', name: id, size: 0, mime: 'application/octet-stream',
  }, signal);
  try {
    const bytes = await readPayload(reader, signal, invalid);
    if (signal.aborted || digest(bytes) !== entry.versionKey) throw new Error(invalid);
    const salt = decodeChatUtf8(bytes.subarray(0, saltLength));
    if (!uuid.test(salt)) throw new Error(invalid);
    const content = format.parse(decodeChatUtf8(bytes.subarray(saltLength)));
    return { ...content, salt, title: entry.title,
      revision: entry.revision, modified: entry.modified, deleted: false };
  } finally { reader.close(); }
}
