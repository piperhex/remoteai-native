import type { DocumentSource, SaveStatus } from '../conversation/discoveryDocument';
import { decodeChatUtf8 } from '../remote-chat/utf8';
import type { MapController } from './controller';
import type { MapLibrary } from './library';
import { fitsMapRequest, topics, type MapTopic } from './model';
import { bookForFile } from './rmind';
import { encodeBook } from './workbook';

function attachments(tree: MapTopic) {
  return topics(tree).flatMap(node => node.files?.map(file => JSON.stringify([node.id, file])) ?? []).sort();
}

function available(map: MapController) {
  return !map.file.deleted && !map.state.conflict && map.state.status !== 'saveError' && map.matchesStorage();
}

function replace(map: MapController, before: MapTopic, bytes: Uint8Array): SaveStatus {
  if (before !== map.tree || !available(map)) return 'changed';
  let tree: MapTopic;
  try { tree = encodeBook(JSON.parse(decodeChatUtf8(bytes))); }
  catch { return 'invalid'; }
  // Linked originals are not in the snapshot. Neither unlink them nor accept invented hashes.
  if (JSON.stringify(attachments(tree)) !== JSON.stringify(attachments(before))) return 'invalid';
  const { revision, name, active } = map.file;
  if (!fitsMapRequest({ revision, name, device: map.options.device, document: tree }, map.limits)) return 'invalid';
  const book = bookForFile(tree);
  const selected = book.sheets.find(sheet => sheet.root.id === active) ?? book.sheets[0];
  map.editBook(book, selected.root.id);
  return 'saved';
}

export function mapDocumentSource(library: MapLibrary, id: string): DocumentSource {
  return { id, read: async signal => {
    const map = await library.prepare(id, true);
    if (map === library.current()) await library.finishEditing();
    if (signal.aborted || !available(map)) return;
    const before = map.tree;
    return { bytes: JSON.stringify(bookForFile(before)),
      replace: bytes => signal.aborted ? 'unavailable' : replace(map, before, bytes) };
  } };
}
