import type { FolderPreferences } from '../library/preferences';
import type { LibraryTree } from '../library/tree';
import type { LoungeAttachmentManager } from '../lounge/attachmentManager';
import type { AttachmentSource } from '../lounge/attachments';

export const titleLimit = 128;
export const maxSyncMiB = 16;
export const maxReplicaBytes = maxSyncMiB * 1024 * 1024;
export const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const invalid = () => new Error('invalid-directory');

export interface ReplicaChange {
  revision: number;
  title: string;
  versionKey: string;
  deleted: boolean;
}
export interface ReplicaEntry extends ReplicaChange {
  id: string;
  modified: number;
}
export interface ReplicaDirectory {
  list(): Promise<unknown>;
  putTree?(tree: LibraryTree): Promise<unknown>;
  put(id: string, change: ReplicaChange): Promise<unknown>;
}

export type ReplicaCopy<Body> = Body & {
  revision: number;
  modified: number;
  title: string;
  salt: string;
  deleted: boolean;
};

/** Keep the published copy readable while a new version is being edited or acknowledged. */
export interface ReplicaRecord<Body> {
  id: string;
  remote?: ReplicaEntry;
  copy?: ReplicaCopy<Body>;
  // Keep the exact projection across restarts and language changes, including a fallback title.
  outgoing?: { copy: ReplicaCopy<Body>; change: ReplicaChange };
  draft?: ReplicaCopy<Body>;
}

export interface ReplicaStore<Body> {
  list(): Promise<ReplicaRecord<Body>[]>;
  read(id: string): Promise<ReplicaRecord<Body> | undefined>;
  /** A shared store returns rows concurrently changed by a different tab instead of overwriting them. */
  write(records: ReplicaRecord<Body>[]): Promise<void | ReplicaRecord<Body>[]>;
}

export type ReplicaSource = (id: string) => Promise<AttachmentSource | undefined>;
export type BindSource = (source: ReplicaSource) => () => void;

export interface ReplicaOptions<Body> {
  scope: string;
  preferences?: FolderPreferences;
  store: ReplicaStore<Body>;
  peers: Pick<LoungeAttachmentManager, 'openReader'>;
  directory?: ReplicaDirectory;
  newId(): string;
}

/** The serialized body and its private salt only travel on the encrypted device connection. */
export interface ReplicaFormat<Body> {
  kind: 'notes' | 'boards';
  idPattern: RegExp;
  versionId(id: string, key: string): string;
  invalid: string;
  empty: Body;
  serialize(body: Body): string;
  parse(text: string): Body;
  title(title: string): string;
  conflictTitle(title: string): string;
  matches?(copy: Body, query: string): boolean;
}

export interface Selection {
  read(): string | null | undefined;
  save(id?: string): void;
}

export const currentCopy = <Body>(row: ReplicaRecord<Body>) => row.draft ?? row.outgoing?.copy ?? row.copy;
export const currentEntry = <Body>(row: ReplicaRecord<Body>) => row.draft ?? row.outgoing?.copy ?? row.remote ?? row.copy;
const versionKeyFormat = /^[0-9a-f]{64}$/;
export const cleanTitle = (text: string) =>
  Array.from(text.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')).slice(0, titleLimit).join('');

function parseEntry(data: unknown): ReplicaEntry {
  if (!data || typeof data !== 'object') throw invalid();
  const { id, title, revision, versionKey, modified, deleted } = data as ReplicaEntry;
  if (typeof id !== 'string' || !uuid.test(id) || id === '00000000-0000-0000-0000-000000000000'
    || !Number.isSafeInteger(revision) || revision <= 0
    || !Number.isSafeInteger(modified) || modified <= 0 || modified > 8.64e15 || typeof deleted !== 'boolean'
    || typeof title !== 'string' || typeof versionKey !== 'string') throw invalid();
  if (deleted) {
    if (title || versionKey) throw invalid();
  } else if (!title || cleanTitle(title).trim() !== title || !versionKeyFormat.test(versionKey)) {
    throw invalid();
  }
  return { id, title, revision, versionKey, modified, deleted };
}

export function parseDirectory(data: unknown): ReplicaEntry[] {
  if (!data || typeof data !== 'object' || !('entries' in data) || !Array.isArray(data.entries)) throw invalid();
  const entries = data.entries.map(parseEntry);
  if (new Set(entries.map(entry => entry.id)).size !== entries.length) throw invalid();
  return entries;
}

export function parseReply(data: unknown, id: string, input: ReplicaChange) {
  if (!data || typeof data !== 'object' || !('entry' in data) ||
    !('conflict' in data) || typeof data.conflict !== 'boolean') throw invalid();
  const entry = parseEntry(data.entry);
  if (entry.id !== id || entry.revision <= input.revision) throw invalid();
  if (!data.conflict && (entry.versionKey !== input.versionKey || entry.title !== input.title
    || entry.deleted !== input.deleted)) throw invalid();
  return entry;
}
