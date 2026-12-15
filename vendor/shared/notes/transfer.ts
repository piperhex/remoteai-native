import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { fromByteArray, toByteArray } from 'base64-js';
import { ATTACHMENT_CHUNK_BYTES, noteAttachmentPattern } from '../lounge/attachments';
import { decodeChatUtf8 } from '../remote-chat/utf8';
import { maxNoteBytes, uuid, versionId, type NoteChange, type NoteCopy, type NoteEntry, type NoteOptions } from './model';

const headerLength = 4;
const saltLength = 36;
const invalid = () => new Error('client.notes.invalid');
const payload = (copy: NoteCopy) => utf8ToBytes(copy.salt + copy.markdown);
const digest = (bytes: Uint8Array) => bytesToHex(sha256(bytes));

// Explicit projection is the only boundary to directory APIs. Never derive titles from body text.
export function directoryChange(copy: NoteCopy): NoteChange {
  const { revision, title, deleted } = copy;
  const versionKey = deleted ? '' : digest(payload(copy));
  return { revision, title: deleted ? '' : title, versionKey, deleted };
}

export function fitsTransfer(copy: NoteCopy) {
  // Three bytes per UTF-16 code unit is an upper bound. Avoid encoding on every keystroke.
  return copy.deleted || copy.markdown.length * 3 <= maxNoteBytes
    || (copy.markdown.length <= maxNoteBytes && utf8ToBytes(copy.markdown).length <= maxNoteBytes);
}

export function bindNotes({ peers, store }: NoteOptions) {
  return peers.bindNoteSource(async id => {
    const match = noteAttachmentPattern.exec(id);
    if (!match) return;
    const record = await store.read(match[1]);
    if (!record || record.id !== match[1] || record.remote?.deleted || record.draft?.deleted
      || record.outgoing?.copy.deleted) return;
    for (const copy of [record.outgoing?.copy, record.copy]) {
      if (!copy || copy.deleted || !uuid.test(copy.salt)) continue;
      const bytes = payload(copy);
      if (bytes.length > maxNoteBytes + saltLength || digest(bytes) !== match[2]) continue;
      const data = new Uint8Array(headerLength + bytes.length);
      new DataView(data.buffer).setUint32(0, bytes.length);
      data.set(bytes, headerLength);
      return { name: id, mime: 'application/octet-stream', size: data.length,
        read: async (start, length) => fromByteArray(data.subarray(start, start + length)) };
    }
  });
}

type Reader = Awaited<ReturnType<NoteOptions['peers']['openReader']>>;
async function readPayload(reader: Reader, signal: AbortSignal) {
  const header = toByteArray(await reader.read(0, headerLength));
  if (header.length !== headerLength) throw invalid();
  const length = new DataView(header.buffer, header.byteOffset, header.length).getUint32(0);
  if (length < saltLength || length > maxNoteBytes + saltLength) throw invalid();
  const bytes = new Uint8Array(length);
  for (let offset = 0; offset < length; offset += ATTACHMENT_CHUNK_BYTES) {
    if (signal.aborted) throw invalid();
    const size = Math.min(length - offset, ATTACHMENT_CHUNK_BYTES);
    const chunk = toByteArray(await reader.read(headerLength + offset, size));
    if (chunk.length !== size) throw invalid();
    bytes.set(chunk, offset);
  }
  return bytes;
}

export async function receiveNote(entry: NoteEntry, options: NoteOptions, signal: AbortSignal): Promise<NoteCopy> {
  const id = versionId(entry.id, entry.versionKey);
  if (entry.deleted || signal.aborted || !noteAttachmentPattern.test(id)) throw invalid();
  const reader = await options.peers.openReader({
    kind: 'file', id, device: '', name: id, size: 0, mime: 'application/octet-stream',
  }, signal);
  try {
    const bytes = await readPayload(reader, signal);
    if (signal.aborted || digest(bytes) !== entry.versionKey) throw invalid();
    const salt = decodeChatUtf8(bytes.subarray(0, saltLength));
    if (!uuid.test(salt)) throw invalid();
    return { salt, markdown: decodeChatUtf8(bytes.subarray(saltLength)), title: entry.title,
      revision: entry.revision, modified: entry.modified, deleted: false };
  } finally { reader.close(); }
}
