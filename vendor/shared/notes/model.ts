import { displayText } from '../localization/messages';
import { noteAttachmentPattern } from '../lounge/attachments';
import type { LoungeAttachmentManager } from '../lounge/attachmentManager';
import type { ReplicaCopy, ReplicaFormat, ReplicaOptions, ReplicaRecord, ReplicaStore } from '../replicas/model';
import type { NotePreferences } from './preferences';

export { cleanTitle, currentCopy, currentEntry as currentNote, maxReplicaBytes as maxNoteBytes,
  maxSyncMiB, parseDirectory, parseReply, titleLimit, uuid, type ReplicaChange as NoteChange,
  type ReplicaDirectory as NoteDirectory, type ReplicaEntry as NoteEntry } from '../replicas/model';

export const directoryPath = '/api/v1/notes';
export type NoteBody = { markdown: string };
export type NoteCopy = ReplicaCopy<NoteBody>;
export type NoteRecord = ReplicaRecord<NoteBody>;
export type NoteStore = ReplicaStore<NoteBody>;

export interface NoteOptions extends ReplicaOptions<NoteBody> {
  preferences: NotePreferences;
  peers: Pick<LoungeAttachmentManager, 'openReader' | 'bindNoteSource'>;
}

export const versionId = (id: string, key: string) => `note-${id}-${key}`;
export const noteFormat: ReplicaFormat<NoteBody> = {
  idPattern: noteAttachmentPattern, versionId, invalid: 'client.notes.invalid',
  empty: { markdown: '' },
  serialize: copy => copy.markdown,
  parse: markdown => ({ markdown }),
  title: title => title.trim() || displayText('client.notes.untitled'),
  conflictTitle: title => displayText('client.notes.conflictTitle', { title }),
  matches: (copy, query) => copy.markdown.toLowerCase().includes(query),
};
