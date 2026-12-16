import { cleanTree, topics, type MapTopic } from './model';
import { sheetOptions, sheetRecords } from './sheetOptions';

const invalid = () => new Error('client.mindMap.invalid');
function settings(value: unknown, root: MapTopic) {
  return sheetOptions(value, root, new Set(topics(root).map(node => node.id)));
}

export type MapSheet = ReturnType<typeof sheetOptions> & { root: MapTopic };
export interface MapBook { sheets: MapSheet[] }

// The existing sync endpoint accepts plain trees only. Keep real topics and files in that tree so replica
// inventory, size limits and conflict detection still work. Only sheet settings go into the versioned index.
const bookId = 'remoteai_workbook_v2';
const header = 'RemoteAI/MindMap/2';
const partId = 'remoteai_index_';
const partLength = 4000; // UTF-16 units, below the service's 16 KiB UTF-8 per topic even for CJK.
function chunks(text: string) {
  const result: MapTopic[] = [];
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + partLength, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    result.push({ id: partId + result.length, topic: text.slice(start, end) });
    start = end;
  }
  return result;
}

export function encodeBook(input: unknown, active?: string): MapTopic {
  if (!input || typeof input !== 'object' || !('sheets' in input)) throw invalid();
  const sheets = sheetRecords(input.sheets);
  const roots = sheets.map(sheet => cleanTree(sheet.root as MapTopic));
  // A plain sheet must never be interpreted as an encoded workbook when it is reopened.
  if (roots.some(root => root.id === bookId && root.topic === header)) throw invalid();
  if (active != null && !roots.some(root => root.id === active)) throw invalid();
  const options = sheets.map((sheet, i) => settings(sheet, roots[i]));
  const first = options[0];
  if (sheets.length === 1 && first.layout === 'both' && !first.name && !first.marks.length && !first.groups.length
    && !first.arrows.length && !Object.keys(first.canvas).length) return roots[0];
  const index = JSON.stringify(options.map((item, i) => ({ ...item, id: roots[i].id })));
  return cleanTree({ id: bookId, topic: header, children: [...roots, ...chunks(index)] });
}

export function decodeBook(tree: MapTopic): MapBook | undefined {
  if (tree.id !== bookId || tree.topic !== header) return;
  const children = tree.children ?? [];
  const count = children.findIndex(child => child.id === partId + '0');
  if (count < 1 || tree.files) throw invalid();
  const text = children.slice(count).map((part, i) => {
    if (part.id !== partId + i || part.children || part.files) throw invalid();
    return part.topic;
  }).join('');
  const index = sheetRecords(JSON.parse(text));
  if (index.length !== count) throw invalid();
  return { sheets: index.map((item, i) => {
    const root = children[i];
    if (item.id !== root.id) throw invalid();
    return { ...settings(item, root), root };
  }) };
}
