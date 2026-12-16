import { useEffect, useRef, useState } from 'react';
import type { NoteLibrary } from './library';
import { noteDownloadSource, NoteFileError, readMarkdown, type MarkdownFile } from './markdownFiles';

export type PickMarkdown = () => Promise<MarkdownFile[]>;
export interface NoteFiles {
  pick: PickMarkdown;
  save(source: ReturnType<typeof noteDownloadSource>, markdown: string): Promise<'saved' | 'cancelled'>;
}

interface FileOptions { files: NoteFiles; owner: string; clearSearch(): void }

export function useNoteFiles(library: NoteLibrary, active: boolean, { files, owner, clearSearch }: FileOptions) {
  const pending = useRef<AbortController | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setBusy(false);
    return () => {
      pending.current?.abort();
      pending.current = undefined;
    };
  }, [library, active, owner]);

  const run = async (operation: (signal: AbortSignal) => Promise<void>, failure: 'importFailed' | 'exportFailed') => {
    if (!active || !library.loaded || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try { await operation(controller.signal); }
    catch (error) {
      if (controller.signal.aborted) return;
      if (failure === 'exportFailed' && error instanceof Error && error.message === 'client.downloads.browser.limit') {
        library.notify('downloadsFull');
      } else library.notify(error instanceof NoteFileError ? error.issue : failure);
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
    if (library.notice === 'exported' || library.notice === 'downloadsFull') library.notify();
    const copy = await library.copyForExport(id, signal);
    if (signal.aborted) return;
    if (!copy || !owner) throw new NoteFileError('exportFailed');
    const result = await files.save(noteDownloadSource(owner, copy.title), copy.markdown);
    if (result === 'saved' && !signal.aborted) library.notify('exported');
  }, 'exportFailed');
  return { busy, importFiles, pick: () => importFiles(files.pick), exportNote };
}
