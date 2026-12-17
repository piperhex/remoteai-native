import { ReplicaLibrary, type ReplicaNotice } from '../replicas/library';
import { noteFormat, type NoteBody, type NoteOptions } from './model';
import type { NoteFileIssue } from './markdownFiles';

type FileNotice = 'copied' | 'copyFailed' | 'exported' | 'downloadsFull' | 'renameFailed' | NoteFileIssue;
export type NoteNotice = ReplicaNotice | FileNotice;

export class NoteLibrary extends ReplicaLibrary<NoteBody, NoteOptions, FileNotice> {
  constructor(options: NoteOptions) {
    const { peers, preferences, scope } = options;
    super(options, noteFormat, source => peers.bindNoteSource(source), {
      read: () => preferences.openNote(scope),
      save: id => preferences.saveOpenNote(scope, id),
    });
  }

  edit({ title, markdown }: { title?: string; markdown?: string }) {
    this.update(title, markdown === undefined ? undefined : { markdown });
  }
}
