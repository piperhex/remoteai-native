import { EditorState, Prec, StateField, type Text } from '@codemirror/state';
import { Chunk } from '@codemirror/merge';
import { gutter, GutterMarker } from '@codemirror/view';
import type { ProjectBlame, ProjectBlameCommit } from './protocol';
import { blameCommitAt, blameRecencyOpacity, commitDateTime } from './blame';
import { blameTooltip } from './blameTooltip';
import './blameGutter.css';

const DIFF_OPTIONS = { scanLimit: 500, timeout: 50 };

/** Only unchanged complete lines inherit an author; ambiguous diff spans remain uncommitted. */
export function originalBlameLine(source: Text, chunks: readonly Chunk[], position: number): number | null {
  let offset = 0;
  for (const chunk of chunks) {
    if (chunk.fromB > position) break;
    if (chunk.toB > position) return null;
    offset = chunk.toA - chunk.toB;
  }
  const original = position + offset;
  return original < 0 || original > source.length ? null : source.lineAt(original).number;
}

class BlameMarker extends GutterMarker {
  constructor(private commit: ProjectBlameCommit | undefined, private uncommitted: string,
    private now: number) { super(); }
  eq(other: BlameMarker) {
    return this.commit === other.commit && this.uncommitted === other.uncommitted && this.now === other.now;
  }
  toDOM() {
    const element = document.createElement('span');
    element.className = 'pf-blame-label';
    const date = this.commit ? commitDateTime(this.commit).slice(0, 10) : '';
    const text = this.commit ? `${date}  ${this.commit.author}` : this.uncommitted;
    const label = document.createElement('span');
    label.className = 'pf-blame-text'; label.textContent = text;
    element.append(label);
    element.dataset.commit = this.commit?.hash ?? '';
    element.dataset.blameDetails = this.commit
      ? `${text}\n${this.commit.hash.slice(0, 12)}\n${this.commit.summary}` : text;
    if (this.commit) {
      element.style.setProperty('--pf-blame-opacity', String(blameRecencyOpacity(this.commit.time, this.now)));
    }
    return element;
  }
}

export function blameGutter(blame: ProjectBlame, baseline: string, uncommitted: string) {
  const now = Date.now() / 1000;
  const source = EditorState.create({ doc: baseline }).doc;
  const chunks = StateField.define({
    create: state => Chunk.build(source, state.doc, DIFF_OPTIONS),
    update: (value, transaction) => transaction.docChanged
      ? Chunk.updateB(value, source, transaction.state.doc, transaction.changes, DIFF_OPTIONS) : value,
  });
  const column = gutter({
    class: 'pf-blame-gutter',
    lineMarker: (view, line) => {
      const current = view.state.doc.lineAt(line.from);
      // Git has no annotation for the extra editor row after a final newline.
      if (current.number === view.state.doc.lines && !current.length) return null;
      const original = originalBlameLine(source, view.state.field(chunks), line.from);
      return new BlameMarker(blameCommitAt(blame, original), uncommitted, now);
    },
    lineMarkerChange: update => update.docChanged,
  });
  return [chunks, Prec.high(column), blameTooltip];
}
