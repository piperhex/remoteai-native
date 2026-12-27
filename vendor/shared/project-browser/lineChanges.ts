import { EditorState, StateField, type Text } from '@codemirror/state';
import { Chunk } from '@codemirror/merge';
import { EditorView, GutterMarker, gutter } from '@codemirror/view';

const options = { scanLimit: 500, timeout: 50 };

export interface ChangeSnapshot {
  original: Text;
  doc: Text;
  chunks: readonly Chunk[];
}

export function restoreChanges(original: Text, chunk: Chunk) {
  return chunk.changes.map(change => ({
    from: chunk.fromB + change.fromB,
    to: chunk.fromB + change.toB,
    insert: original.slice(chunk.fromA + change.fromA, chunk.fromA + change.toA),
  }));
}

class Marker extends GutterMarker {
  constructor(readonly index: number, readonly kind: string) { super(); }
  eq(other: Marker) { return this.index === other.index && this.kind === other.kind; }
  toDOM() {
    const mark = document.createElement('span');
    mark.className = 'pf-change-marker';
    mark.dataset.chunk = String(this.index);
    mark.dataset.kind = this.kind;
    return mark;
  }
}

function marker(items: readonly Chunk[], position: number) {
  let low = 0, high = items.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (items[middle].fromB <= position) low = middle + 1;
    else high = middle;
  }
  const chunk = items[low - 1];
  if (!chunk || (position >= chunk.toB && position !== chunk.fromB)) return null;
  const kind = chunk.fromA === chunk.toA ? 'added' : chunk.fromB === chunk.toB ? 'deleted' : 'updated';
  return new Marker(low - 1, kind);
}

/** The original text never changes as the draft is edited. Update only chunks near each edit. */
export function lineChanges(baseline: string, publish: (snapshot: ChangeSnapshot) => void) {
  const original = EditorState.create({ doc: baseline }).doc;
  const chunks = StateField.define({
    create: state => Chunk.build(original, state.doc, options),
    update: (value, tx) => tx.docChanged
      ? Chunk.updateB(value, original, tx.state.doc, tx.changes, options) : value,
  });
  return [chunks, gutter({
    class: 'pf-change-gutter',
    lineMarker: (view, line) => marker(view.state.field(chunks), line.from),
    lineMarkerChange: update => update.docChanged,
  }), EditorView.updateListener.of(update => {
    const current = update.state.field(chunks, false);
    if (current && current !== update.startState.field(chunks, false)) {
      publish({ original, doc: update.state.doc, chunks: current });
    }
  })];
}
