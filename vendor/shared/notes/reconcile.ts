import * as replicas from '../replicas/reconcile';
import { noteFormat, type NoteCopy, type NoteEntry, type NoteRecord } from './model';

export const noteTitle = noteFormat.title;
export const publishedFields = (copy: NoteCopy) => replicas.publishedFields(copy, noteFormat);
export const reconcile = (row: NoteRecord, entry: NoteEntry, newId: () => string) =>
  replicas.reconcile(row, entry, newId, noteFormat);
