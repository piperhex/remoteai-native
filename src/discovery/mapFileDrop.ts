import { checkMapFile } from '../../vendor/shared/mind-map/rmind';
import type { SendEditor } from '../../vendor/shared/mind-map/editorFiles';

type Document = { state: 'file'; name: string; uri: string; size: number };
export type MapDrop = Document | { state: 'over' | 'leave' | 'mapFileType' | 'mapFileTooLarge' | 'fileError' };

// Only the native view can grant access. Never accept a cache path back from the editor.
export function mapFileDrop(send: SendEditor, read: (uri: string, size: number) => Promise<Uint8Array>,
  release: (uri: string) => void) {
  let token = 0;
  let pending: Document | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function close() {
    clearTimeout(timer);
    if (pending) release(pending.uri);
    pending = undefined;
  }
  function receive(event: MapDrop) {
    if (event.state === 'over' || event.state === 'leave') {
      return send({ type: 'mapDrag', dragging: event.state === 'over' });
    }
    if (event.state !== 'file') return send({ type: 'hint', key: event.state });
    close();
    pending = event;
    // A modal or an ongoing exchange can decline the drop without requesting its contents.
    timer = setTimeout(close, 10_000);
    send({ type: 'nativeMapDrop', file: { name: event.name, size: event.size, token: ++token } });
  }
  async function readDrop(id: unknown) {
    if (!pending || token !== id) throw new Error('client.mindMap.fileError');
    const { name, uri, size } = pending;
    pending = undefined;
    clearTimeout(timer);
    try {
      checkMapFile(name, size);
      return { name, mime: '', bytes: await read(uri, size) };
    } finally { release(uri); }
  }
  return { receive, readDrop, close };
}
