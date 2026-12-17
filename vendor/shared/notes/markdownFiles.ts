import { noteExportId } from '../downloads/exportSource';
import { portableFilename } from '../downloads/portableFilename';
import { displayText } from '../localization/messages';
import { decodeChatUtf8 } from '../remote-chat/utf8';
import { cleanTitle, maxNoteBytes } from './model';
import { noteTitle } from './reconcile';

export interface MarkdownFile {
  name: string;
  size: number;
  read(): Promise<Uint8Array>;
}

export type NoteDocument = { title: string; markdown: string };
export type NoteFileIssue = 'fileType' | 'importLimit' | 'importFailed' | 'exportFailed' | 'folderUnavailable';
export class NoteFileError extends Error {
  constructor(readonly issue: NoteFileIssue) { super('client.notes.' + issue); }
}

const extension = /\.(?:md|markdown)$/i;
export const isMarkdownFile = (name: string) => extension.test(name);
export const markdownMime = 'text/markdown';
export const archiveMime = 'application/zip';

export function markdownFilename(title: string) {
  const base = cleanTitle(title).trim().replace(extension, '').replace(/[\\/]/g, '_').replace(/[. ]+$/, '');
  return portableFilename(noteTitle(base) + '.md');
}

function source(owner: string, path: string) {
  return { owner, deviceId: noteExportId, deviceName: displayText('client.notes.title'),
    scope: 'computer' as const, path };
}

export const noteDownloadSource = (owner: string, title: string) => source(owner, markdownFilename(title));
export const archiveComponent = (title: string) => portableFilename(title.replace(/[\\/]/g, '_'));
export const folderDownloadSource = (owner: string, title: string) =>
  source(owner, portableFilename(archiveComponent(title) + '.zip'));

/** Validate the whole selection before creating any notes. Keep whitespace and line endings intact. */
export async function readMarkdown(files: MarkdownFile[], signal: AbortSignal): Promise<NoteDocument[]> {
  if (files.some(file => !isMarkdownFile(file.name))) throw new NoteFileError('fileType');
  const size = files.reduce((sum, file) => sum + file.size, 0);
  if (size > maxNoteBytes) throw new NoteFileError('importLimit');
  const documents: NoteDocument[] = [];
  let bytes = 0;
  for (const file of files) {
    if (signal.aborted) return [];
    const data = await file.read();
    bytes += data.length;
    if (bytes > maxNoteBytes) throw new NoteFileError('importLimit');
    if (data.length !== file.size || data.includes(0)) throw new NoteFileError('importFailed');
    const title = cleanTitle(file.name.split(/[\\/]/).pop()!.replace(extension, '')).trim();
    try {
      documents.push({ title, markdown: decodeChatUtf8(data).replace(/^\ufeff/, '') });
    } catch { throw new NoteFileError('importFailed'); }
  }
  return documents;
}
