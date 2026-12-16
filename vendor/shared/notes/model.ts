import { noteAttachmentPattern } from '../lounge/attachments';
import type { LoungeAttachmentManager } from '../lounge/attachmentManager';
import type { NotePreferences } from './preferences';

export const directoryPath = '/api/v1/notes';
export const titleLimit = 128;
export const maxSyncMiB = 16;
export const maxNoteBytes = maxSyncMiB * 1024 * 1024;
export const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const invalid = () => new Error('client.notes.invalid');

export interface NoteChange {
  revision: number;
  title: string;
  versionKey: string;
  deleted: boolean;
}
export interface NoteEntry extends NoteChange {
  id: string;
  modified: number;
}
export interface NoteDirectory {
  list(): Promise<unknown>;
  put(id: string, change: NoteChange): Promise<unknown>;
}

export interface NoteCopy {
  revision: number;
  modified: number;
  title: string;
  markdown: string;
  salt: string;
  deleted: boolean;
}

/** Keep the published copy readable while a new version is being edited or acknowledged. */
export interface NoteRecord {
  id: string;
  remote?: NoteEntry;
  copy?: NoteCopy;
  // Keep the exact projection across restarts and language changes, including a fallback title.
  outgoing?: { copy: NoteCopy; change: NoteChange };
  draft?: NoteCopy;
}

export interface NoteStore {
  list(): Promise<NoteRecord[]>;
  read(id: string): Promise<NoteRecord | undefined>;
  /** A shared store returns rows concurrently changed by a different tab instead of overwriting them. */
  write(records: NoteRecord[]): Promise<void | NoteRecord[]>;
}

export interface NoteOptions {
  scope: string;
  preferences: NotePreferences;
  store: NoteStore;
  peers: Pick<LoungeAttachmentManager, 'openReader' | 'bindNoteSource'>;
  directory?: NoteDirectory;
  newId(): string;
}

export const currentCopy = (row: NoteRecord) => row.draft ?? row.outgoing?.copy ?? row.copy;
export const currentNote = (row: NoteRecord) => row.draft ?? row.outgoing?.copy ?? row.remote ?? row.copy;
export const versionId = (id: string, versionKey: string) => `note-${id}-${versionKey}`;
export const cleanTitle = (text: string) =>
  Array.from(text.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')).slice(0, titleLimit).join('');

function parseEntry(data: unknown): NoteEntry {
  if (!data || typeof data !== 'object') throw invalid();
  const { id, title, revision, versionKey, modified, deleted } = data as NoteEntry;
  if (typeof id !== 'string' || !uuid.test(id) || !Number.isSafeInteger(revision) || revision <= 0
    || !Number.isSafeInteger(modified) || modified <= 0 || modified > 8.64e15 || typeof deleted !== 'boolean'
    || typeof title !== 'string' || typeof versionKey !== 'string') throw invalid();
  if (deleted) {
    if (title || versionKey) throw invalid();
  } else if (!title || cleanTitle(title).trim() !== title || !noteAttachmentPattern.test(versionId(id, versionKey))) {
    throw invalid();
  }
  return { id, title, revision, versionKey, modified, deleted };
}

export function parseDirectory(data: unknown): NoteEntry[] {
  if (!data || typeof data !== 'object' || !('entries' in data) || !Array.isArray(data.entries)) throw invalid();
  const entries = data.entries.map(parseEntry);
  if (new Set(entries.map(entry => entry.id)).size !== entries.length) throw invalid();
  return entries;
}

export function parseReply(data: unknown, id: string, input: NoteChange) {
  if (!data || typeof data !== 'object' || !('entry' in data) ||
    !('conflict' in data) || typeof data.conflict !== 'boolean') throw invalid();
  const entry = parseEntry(data.entry);
  if (entry.id !== id || entry.revision <= input.revision) throw invalid();
  if (!data.conflict && (entry.versionKey !== input.versionKey || entry.title !== input.title
    || entry.deleted !== input.deleted)) throw invalid();
  return entry;
}
