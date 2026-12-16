import { fitsTransfer as fits, receiveReplica, replicaSource } from '../replicas/transfer';
import { noteFormat, type NoteCopy, type NoteEntry, type NoteOptions } from './model';

export const fitsTransfer = (copy: NoteCopy) => fits(copy, noteFormat);
export const bindNotes = ({ peers, store }: NoteOptions) => peers.bindNoteSource(replicaSource(store, noteFormat));
export const receiveNote = (entry: NoteEntry, options: NoteOptions, signal: AbortSignal) =>
  receiveReplica(entry, options, signal, noteFormat);
