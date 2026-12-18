import { MapFileSession, type FileHost } from './fileSession';
import { editorLabels } from './model';

interface DecoderHost {
  files: FileHost;
  appearance(): { dark: boolean; size: number; text: (key: string) => string };
}

/** The offline document owns the Xmind decoder on every platform. Keep its library empty.
 * Only the host displays files, handles navigation and authorizes changes to other files. */
export function librarySession(host: DecoderHost) {
  let files: MapFileSession | undefined;
  let started = false;
  function render() {
    if (!files || host.files.library.current()) return;
    const { dark, size, text } = host.appearance();
    host.files.send({ type: 'library', dark, size, labels: editorLabels(text),
      fileExchange: files.settings, files: [], status: '', cloud: false });
  }
  function receive(data: unknown) {
    if (!files || !data || typeof data !== 'object' || !('type' in data)) return;
    if (data.type === 'ready') {
      started = true;
      render();
    }
    files.receive(data);
  }
  function open() {
    files = new MapFileSession(host.files);
    render();
    if (started) files.receive({ type: 'ready' });
    return () => { files?.close(); files = undefined; };
  }
  return { open, render, receive };
}
