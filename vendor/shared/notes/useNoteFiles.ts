import { useEffect, useRef, useState } from 'react';
import type { NoteLibrary } from './library';
import {
  folderDownloadSource, noteDownloadSource, NoteFileError, readMarkdown, type MarkdownFile,
} from './markdownFiles';
import { exportFolder } from './folderArchive';
import { rootFolder } from './tree';

export type PickMarkdown = () => Promise<MarkdownFile[]>;
export interface NoteFiles {
  pick: PickMarkdown;
  save(source: ReturnType<typeof noteDownloadSource>, data: string | Uint8Array): Promise<'saved' | 'cancelled'>;
}

interface FileOptions { files: NoteFiles; owner: string; clearSearch(): void }

export function useNoteFiles(library: NoteLibrary, active: boolean, { files, owner, clearSearch }: FileOptions) {
  const pending = useRef<AbortController | undefined>(undefined);
  const [operation, setOperation] = useState<'import' | 'export' | 'zip'>();
  useEffect(() => {
    setOperation(undefined);
    return () => {
      pending.current?.abort();
      pending.current = undefined;
    };
  }, [library, active, owner]);

  const run = async (kind: 'import' | 'export' | 'zip', perform: (signal: AbortSignal) => Promise<void>) => {
    if (!active || !library.loaded || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setOperation(kind);
    const failure = kind === 'import' ? 'importFailed' : 'exportFailed';
    try { await perform(controller.signal); }
    catch (error) {
      if (controller.signal.aborted) return;
      if (failure === 'exportFailed' && error instanceof Error && error.message === 'client.downloads.browser.limit') {
        library.notify('downloadsFull');
      } else library.notify(error instanceof NoteFileError ? error.issue : failure);
    } finally {
      if (pending.current === controller) { pending.current = undefined; setOperation(undefined); }
    }
  };

  const importFiles = (pick: PickMarkdown, parentId = rootFolder) => run('import', async signal => {
    const documents = await readMarkdown(await pick(), signal);
    if (signal.aborted || !documents.length) return;
    clearSearch();
    library.createIn(parentId, documents);
  });
  const exportNote = (id: string) => run('export', async signal => {
    if (library.notice === 'exported' || library.notice === 'downloadsFull') library.notify();
    const copy = await library.copyForExport(id, signal);
    if (signal.aborted) return;
    if (!copy || !owner) throw new NoteFileError('exportFailed');
    const result = await files.save(noteDownloadSource(owner, copy.title), copy.markdown);
    if (result === 'saved' && !signal.aborted) library.notify('exported');
  });
  const downloadFolder = (id: string) => run('zip', async signal => {
    const contents = library.contents(id);
    if (!contents || !owner) throw new NoteFileError('exportFailed');
    library.notify();
    const bytes = await exportFolder(library, contents, signal);
    if (signal.aborted) return;
    const result = await files.save(folderDownloadSource(owner, contents.folder.title), bytes);
    if (result === 'saved' && !signal.aborted) library.notify('exported');
  });
  return {
    busy: !!operation, packing: operation === 'zip', importFiles, exportNote, downloadFolder,
    pick: () => importFiles(files.pick), pickInto: (id: string) => importFiles(files.pick, id),
  };
}
