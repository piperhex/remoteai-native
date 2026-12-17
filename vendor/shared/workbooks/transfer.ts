import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { fromByteArray, toByteArray } from 'base64-js';
import { ATTACHMENT_CHUNK_BYTES, workbookAttachmentPattern } from '../lounge/attachments';
import type { LoungeAttachmentManager } from '../lounge/attachmentManager';
import { uuid, type ReplicaEntry, type ReplicaSource } from '../replicas/model';
import { isPackage, maxWorkbookBytes } from './model';
import type { WorkbookDatabase } from './store';

export type WorkbookPeers = Pick<LoungeAttachmentManager, 'openReader' | 'bindWorkbookSource'>;
export class InvalidWorkbook extends Error {}

const lengthBytes = 4;
const saltBytes = 36;
const sheetBytes = 4;
const prefixSize = saltBytes + sheetBytes;
const headerSize = lengthBytes + prefixSize;
const hashBatch = 1024 * 1024;
const invalid = () => new InvalidWorkbook('client.workbooks.invalid');

function header(salt: string, sheet: number, length: number) {
  if (!uuid.test(salt) || !Number.isInteger(sheet) || sheet < 0 || sheet > 0xffff_ffff) throw invalid();
  const data = new Uint8Array(headerSize);
  const view = new DataView(data.buffer);
  view.setUint32(0, prefixSize + length);
  data.set(utf8ToBytes(salt), lengthBytes);
  view.setUint32(lengthBytes + saltBytes, sheet);
  return data;
}

/** Hash the original binary package off the local save path. Yield between batches on large imports. */
export async function workbookKey(salt: string, sheet: number, bytes: Uint8Array, signal?: AbortSignal) {
  if (!isPackage(bytes) || bytes.length > maxWorkbookBytes) throw invalid();
  const hash = sha256.create().update(header(salt, sheet, bytes.length).subarray(lengthBytes));
  for (let start = 0; start < bytes.length; start += hashBatch) {
    if (start) await new Promise(resolve => setTimeout(resolve, 0));
    if (signal?.aborted) throw invalid();
    hash.update(bytes.subarray(start, start + hashBatch));
  }
  return bytesToHex(hash.digest());
}

export function workbookSource(db: WorkbookDatabase, signal: AbortSignal): ReplicaSource {
  return async id => {
    const match = workbookAttachmentPattern.exec(id);
    if (!match || signal.aborted) return;
    const data = await db.read(match[1]);
    if (signal.aborted) return;
    const state = data?.info.sync;
    const local = state?.local;
    if (!data || data.info.id !== match[1] || local?.key !== match[2] || state?.pending === 'delete') return;
    if (state?.remote?.versionKey !== local.key && state?.outgoing?.versionKey !== local.key) return;
    const { info, bytes } = data;
    if (bytes.length > maxWorkbookBytes || !isPackage(bytes)) return;
    const prefix = header(local.salt, info.sheet, bytes.length);
    const size = bytes.length + headerSize;
    return { name: id, size, mime: 'application/octet-stream', read: async (offset, length) => {
      if (signal.aborted || offset < 0 || length < 1 || length > ATTACHMENT_CHUNK_BYTES || offset + length > size) {
        throw invalid();
      }
      const start = offset - headerSize;
      if (start >= 0) return fromByteArray(bytes.subarray(start, start + length));
      const chunk = new Uint8Array(length);
      chunk.set(prefix.subarray(offset, offset + length));
      if (start + length > 0) chunk.set(bytes.subarray(0, start + length), -start);
      return fromByteArray(chunk);
    } };
  };
}

function parseHeader(data: Uint8Array) {
  if (data.length !== headerSize) throw invalid();
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const length = view.getUint32(0) - prefixSize;
  const salt = String.fromCharCode(...data.subarray(lengthBytes, lengthBytes + saltBytes));
  if (length < 4 || length > maxWorkbookBytes || !uuid.test(salt)) throw invalid();
  return { length, salt, sheet: view.getUint32(lengthBytes + saltBytes) };
}

/** Only one chunk is encoded at a time, including on phones. Reject incomplete or substituted versions. */
export async function receiveWorkbook(entry: ReplicaEntry, peers: WorkbookPeers, signal: AbortSignal) {
  const id = 'workbook-' + entry.id + '-' + entry.versionKey;
  if (entry.deleted || signal.aborted || !workbookAttachmentPattern.test(id)) throw invalid();
  const reader = await peers.openReader({
    id, name: id, kind: 'file', device: '', size: 0, mime: 'application/octet-stream',
  }, signal);
  try {
    const prefix = toByteArray(await reader.read(0, headerSize));
    const { length, salt, sheet } = parseHeader(prefix);
    const hash = sha256.create().update(prefix.subarray(lengthBytes));
    const bytes = new Uint8Array(length);
    for (let offset = 0; offset < length; offset += ATTACHMENT_CHUNK_BYTES) {
      if (signal.aborted) throw invalid();
      const size = Math.min(ATTACHMENT_CHUNK_BYTES, length - offset);
      const chunk = toByteArray(await reader.read(headerSize + offset, size));
      if (chunk.length !== size) throw invalid();
      hash.update(chunk);
      bytes.set(chunk, offset);
    }
    if (signal.aborted || bytesToHex(hash.digest()) !== entry.versionKey || !isPackage(bytes)) throw invalid();
    return { bytes, sheet, local: { salt, key: entry.versionKey } };
  } finally { reader.close(); }
}
