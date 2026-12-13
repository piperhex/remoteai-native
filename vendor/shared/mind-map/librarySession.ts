import type { MapController } from './controller';
import type { MapLibrary } from './library';
import { coverOutline } from './mapCovers';
import { editorLabels } from './model';

export interface LibraryHost {
  send(value: unknown): void;
  back(): void;
  appearance(): { dark: boolean; size: number; text: (key: string) => string };
}

function card(file: MapController, library: MapLibrary) {
  const { id, modified, name, dirty, active, stored } = file.file;
  const { conflict, status } = file.state;
  const preview = coverOutline(file);
  if (!stored) {
    const remote = library.remoteName(id!) || '';
    return { id, name: remote, preview: { ...preview, text: remote }, loading: true,
      issue: status === 'pending' ? 'fileError' : '' };
  }
  const fallback = file.coverSheet?.name || (preview.text !== file.options.root && preview.text);
  const pending = dirty && !!file.options.exchange;
  const issue = status === 'tooLarge' ? status : pending && 'pending';
  return { id, name: name || fallback || '', preview, modified, active, issue: conflict ? 'fileConflict' : issue };
}

export function librarySession(library: MapLibrary, host: LibraryHost) {
  let closed = false;
  let queued = false;
  let request = 0;
  const visible = () => !closed && !library.current();
  function render() {
    if (!visible()) return;
    const { dark, size, text } = host.appearance();
    host.send({ type: 'library', dark, size, labels: editorLabels(text), lastFile: library.lastFile,
      files: library.entries.map(file => card(file, library)), status: library.status,
      cloud: !!library.options.exchange });
  }
  function schedule() {
    if (queued || !visible()) return;
    queued = true;
    void Promise.resolve().then(() => { queued = false; render(); });
  }
  async function openFile(id: string) {
    const next = ++request;
    try {
      await library.prepare(id, true);
      if (visible() && next === request) library.open(id);
    } catch {
      if (visible() && next === request) host.send({ type: 'hint', key: 'fileError' });
    }
  }
  async function cover(id: string, token: unknown) {
    try {
      const file = await library.prepare(id);
      const url = await library.covers.read(file);
      if (url && visible()) host.send({ type: 'cover', id, url, token });
    } catch { /* Offline cards retain their outline and can be opened again to retry. */ }
  }
  function receive(data: unknown) {
    if (!visible() || !data || typeof data !== 'object' || !('type' in data)) return;
    const action = data as Record<string, unknown>;
    const id = typeof action.id === 'string' ? action.id : '';
    const name = typeof action.name === 'string' ? action.name : '';
    try {
      switch (action.type) {
        case 'ready': render(); break;
        case 'back': host.back(); break;
        case 'sync': void library.refresh(); break;
        case 'newFile': library.create(name); break;
        case 'openFile': void openFile(id); break;
        case 'duplicateFile': library.create(name, id); break;
        case 'renameFile': library.change(id, name); break;
        case 'deleteFile': library.change(id); break;
        case 'cover': void cover(id, action.token); break;
      }
    } catch {
      host.send({ type: 'hint', key: 'fileError' });
    }
  }
  function open() {
    closed = false;
    const unsubscribe = library.subscribe(schedule);
    void library.refresh();
    render();
    return () => { closed = true; unsubscribe(); };
  }
  return { open, render, receive };
}
