import type { DiffContext } from '../../remote-chat/gitExtras/workspace';
import type { CodeLine } from './model';

export interface Fold {
  /** Original hunk offset, stable when other sections expand. */
  id: number;
  oldStart: number;
  newStart: number;
  count: number;
  edge?: 'start' | 'end';
}

export type Openings = ReadonlyMap<number, number> | 'all';

export function foldRange(fold: Fold, left = false) {
  const start = left ? fold.oldStart : fold.newStart;
  return fold.count === 1 ? String(start) : start + ' … ' + (start + fold.count - 1);
}

export function openFold(open: Openings, id: number, fully = false): Openings {
  if (open === 'all') return open;
  // Reveal four more rows at each change, then eight more, then sixteen.
  return new Map(open).set(id, fully ? Infinity : (open.get(id) ?? 0) * 2 + 4);
}

export function sourceLines(text: string) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

function startOfHunk(text: string) {
  const parts = text.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
  if (!parts) return;
  // With a zero count Git names the last line before the insertion.
  return { old: Number(parts[1]) + Number(parts[2] === '0'), next: Number(parts[3]) + Number(parts[4] === '0') };
}

const CONTEXT_ROWS = 4;

function padding(patch: CodeLine[], start: number, step: number) {
  let i = 0;
  while (i < CONTEXT_ROWS && patch[start + i * step]?.line.kind === 'context') i++;
  return CONTEXT_ROWS - i;
}

interface Projection {
  result: CodeLine[];
  patch: CodeLine[];
  lines?: string[];
  open: Openings;
}

function insertGap({ result, patch, lines, open }: Projection, gap: Fold) {
  // Top up Git's usual three context rows to four, preserving very short manual folds.
  const before = gap.edge === 'start' ? 0 : padding(patch, gap.id - 1, -1);
  const after = gap.edge === 'end' ? 0 : padding(patch, gap.id + 1, 1);
  const pad = lines && gap.count > before + after;
  const visible = lines ? (open === 'all' ? Infinity : open.get(gap.id) ?? 0) : 0;
  const head = gap.edge === 'start' ? 0 : Math.min(visible + (pad ? before : 0), gap.count);
  const tail = gap.edge === 'end' ? 0 : Math.min(visible + (pad ? after : 0), gap.count - head);
  const count = gap.count - head - tail;
  const append = (i: number) => {
    const oldLine = gap.oldStart + i;
    const newLine = gap.newStart + i;
    result.push({ offset: -1, line: { kind: 'context', oldLine, newLine, text: lines![newLine - 1] } });
  };
  for (let i = 0; i < head; i++) append(i);
  if (count) {
    const fold = { ...gap, oldStart: gap.oldStart + head, newStart: gap.newStart + head, count };
    result.push({ offset: -1, line: { kind: 'hunk', text: '' }, fold });
  }
  for (let i = gap.count - tail; i < gap.count; i++) append(i);
}

/** Derive both coordinates from the original hunks. Never renumber selectable patch rows. */
export function projectContext(patch: CodeLine[], source: DiffContext | undefined, open: Openings) {
  const lines = source?.text === undefined ? undefined : sourceLines(source.text);
  const length = source?.lines;
  if (length !== undefined && (!Number.isSafeInteger(length) || length < 0 || length > 100_000
    || (lines && lines.length !== length))) return;
  const result: CodeLine[] = [];
  const projection = { result, patch, lines, open };
  let old = 1;
  let next = 1;
  let started = false;
  let gaps = 0;
  for (const entry of patch) {
    const { line } = entry;
    if (line.kind === 'hunk') {
      const at = startOfHunk(line.text);
      if (!at || !Number.isSafeInteger(at.next) || !Number.isSafeInteger(at.old)
        || at.next < next || at.old - old !== at.next - next || (length !== undefined && at.next > length + 1)) return;
      if (at.next > next) {
        insertGap(projection, { id: entry.offset, oldStart: old, newStart: next,
          count: at.next - next, edge: started ? undefined : 'start' });
        gaps++;
      }
      started = true;
      old = at.old;
      next = at.next;
      continue;
    }
    if (line.kind === 'meta') continue;
    if (line.oldLine !== undefined && line.oldLine !== old++) return;
    if (line.newLine !== undefined && (line.newLine !== next || (lines && lines[next - 1] !== line.text))) return;
    if (line.newLine !== undefined) next++;
    result.push(entry);
  }
  if (!started || (length !== undefined && next > length + 1)) return;
  if (length !== undefined && next <= length) {
    insertGap(projection, { id: patch.length, oldStart: old, newStart: next, count: length - next + 1,
      edge: 'end' });
    gaps++;
  }
  return { result, gaps, verified: !!lines };
}
