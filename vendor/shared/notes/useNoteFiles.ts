import { useEffect, useRef, useState } from 'react';
import type { NoteLibrary } from './library';
import { markdownFilename, NoteFileError, readMarkdown, type MarkdownFile } from './markdownFiles';

export type PickMarkdown = () => Promise<MarkdownFile[]>;
export interface NoteFiles {
  pick: PickMarkdown;
  save(name: string, markdown: string): Promise<'saved' | 'started' | 'cancelled'>;
}

export function useNoteFiles(library: NoteLibrary, active: boolean, files: NoteFiles, clearSearch: () => void) {
  const pending = useRef<AbortController | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setBusy(false);
    return () => {
      pending.current?.abort();
      pending.current = undefined;
    };
  }, [library, active]);

  const run = async (operation: (signal: AbortSignal) => Promise<void>, failure: 'importFailed' | 'exportFailed') => {
    if (!active || !library.loaded || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try { await operation(controller.signal); }
    catch (error) {
      if (!controller.signal.aborted) library.notify(error instanceof NoteFileError ? error.issue : failure);
    } finally {
      if (pending.current === controller) { pending.current = undefined; setBusy(false); }
    }
  };

  const importFiles = (pick: PickMarkdown) => run(async signal => {
    const documents = await readMarkdown(await pick(), signal);
    if (signal.aborted || !documents.length) return;
    clearSearch();
    library.create(documents);
  }, 'importFailed');
  const exportNote = (id: string) => run(async signal => {
    const copy = await library.copyForExport(id, signal);
    if (signal.aborted) return;
    if (!copy) throw new NoteFileError('exportFailed');
    const result = await files.save(markdownFilename(copy.title), copy.markdown);
    if (result === 'saved' && !signal.aborted) library.notify('exported');
  }, 'exportFailed');
  return { busy, importFiles, pick: () => importFiles(files.pick), exportNote };
}
