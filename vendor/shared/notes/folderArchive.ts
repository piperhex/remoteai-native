import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { archiveComponent, markdownFilename, NoteFileError } from './markdownFiles';
import type { FolderContents, NoteLibrary } from './library';
import { currentNote } from './model';

const encoder = new TextEncoder();
const maxComponentBytes = 255;
const maxZipEntries = 0xfffe;
const maxZipSize = 0xffffffff;
const blockBytes = 128 * 1024;
const key = (name: string) => name.normalize('NFC').toLowerCase();

// Reserve the suffix before truncating, including for names already at the filesystem byte limit.
function unique(name: string, taken: Set<string>, extension = '') {
  let candidate = name;
  const stem = Array.from(name.slice(0, name.length - extension.length));
  for (let n = 2; taken.has(key(candidate)); n++) {
    const suffix = ' (' + n + ')' + extension;
    while (encoder.encode(stem.join('') + suffix).length > maxComponentBytes) stem.pop();
    candidate = stem.join('') + suffix;
  }
  taken.add(key(candidate));
  return candidate;
}

function archivePaths(contents: FolderContents) {
  const { folder, index, files: notes } = contents;
  const folders = new Map([[folder.id, { path: '', taken: new Set<string>() }]]);
  const files = new Map<string, string>();
  for (const [id, { path, taken }] of folders) {
    for (const child of index.children.get(id) ?? []) {
      const dir = path + unique(archiveComponent(child.title), taken) + '/';
      folders.set(child.id, { path: dir, taken: new Set() });
    }
  }
  for (const [id, row] of notes) {
    const { path, taken } = folders.get(index.parents.get(id)!)!;
    files.set(id, path + unique(markdownFilename(currentNote(row)!.title), taken, '.md'));
  }
  return { folders, files };
}

class Archive {
  private chunks: Uint8Array[] = [];
  private length = 0;
  private finished = false;
  private zip = new Zip((error, chunk, final) => {
    if (error) throw error;
    this.length += chunk.length;
    if (this.length >= maxZipSize) throw new NoteFileError('exportFailed');
    this.chunks.push(chunk);
    this.finished = final;
  });

  directory(path: string) {
    const entry = new ZipPassThrough(path);
    entry.attrs = 16;
    this.zip.add(entry);
    entry.push(new Uint8Array(), true);
  }

  async markdown(path: string, text: string, tick: () => Promise<void>) {
    const entry = new ZipDeflate(path, { level: 6 });
    this.zip.add(entry);
    const bytes = encoder.encode(text);
    if (bytes.length >= maxZipSize) throw new NoteFileError('exportFailed');
    for (let start = 0; start < bytes.length; start += blockBytes) {
      entry.push(bytes.subarray(start, start + blockBytes));
      await tick();
    }
    entry.push(new Uint8Array(), true);
  }

  finish() {
    this.zip.end();
    if (!this.finished) throw new NoteFileError('exportFailed');
    const result = new Uint8Array(this.length);
    let offset = 0;
    for (const chunk of this.chunks) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    return result;
  }
}

/** Obtain missing bodies one at a time. Never publish a partial or stale archive. */
export async function exportFolder(library: NoteLibrary, contents: FolderContents, signal: AbortSignal) {
  if (contents.ids.size - 1 + contents.files.size > maxZipEntries) throw new NoteFileError('exportFailed');
  const { folders, files } = archivePaths(contents);
  let lastYield = Date.now();
  async function tick() {
    if (Date.now() - lastYield > 12) {
      await new Promise(resolve => setTimeout(resolve, 0));
      lastYield = Date.now();
    }
    if (signal.aborted) throw new NoteFileError('exportFailed');
  }
  const archive = new Archive();
  for (const { path } of folders.values()) {
    if (path) archive.directory(path);
    await tick();
  }
  for (const [id, path] of files) {
    const copy = await library.copyForExport(id, signal, true).catch(() => undefined);
    if (!copy || signal.aborted) throw new NoteFileError('folderUnavailable');
    await archive.markdown(path, copy.markdown, tick);
    await tick();
  }
  if (!library.unchanged(contents)) throw new NoteFileError('exportFailed');
  return archive.finish();
}
