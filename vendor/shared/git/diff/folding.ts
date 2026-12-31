import type { DiffContext } from '../../remote-chat/gitExtras/workspace';
import { alignGap, cropRun, sameContext, type ContextRun, type Coordinates, type SourceRows } from './contextRows';
import type { CodeLine } from './model';

export interface Fold extends Coordinates {
  /** Original hunk offset, stable when other sections expand. */
  id: number;
  count: number;
  edge?: 'start' | 'end';
}

export interface ComparisonSource extends DiffContext {
  /** Actual preimage reconstructed from the same version's unfiltered patch. */
  before?: readonly string[];
  /** A line-count-only preview does not locate trailing deletions ignored by Git. */
  filteredPreview?: boolean;
}

export type Openings = ReadonlyMap<number, number> | 'all';

export function foldRange(fold: Fold, left = false) {
  const start = left ? fold.oldStart : fold.newStart;
  const count = left ? fold.oldCount : fold.newCount;
  if (count === 0) return '…';
  return count === 1 ? String(start) : start + ' … ' + (start + count - 1);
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
  result: (CodeLine | ContextRun)[];
  patch: CodeLine[];
  rows?: SourceRows;
  open: Openings;
}

function foldedLine(fold: Fold): CodeLine {
  return { offset: -1, line: { kind: 'hunk', text: '' }, fold };
}

function shrink(fold: Fold, run: ContextRun, head: boolean) {
  if (head) {
    fold.oldStart += run.oldCount;
    fold.newStart += run.newCount;
  }
  fold.oldCount -= run.oldCount;
  fold.newCount -= run.newCount;
  fold.count -= run.count;
}

function insertGap({ result, patch, rows, open }: Projection, gap: Omit<Fold, 'count'>) {
  if (!rows) {
    result.push(foldedLine({ ...gap, count: Math.max(gap.oldCount, gap.newCount) }));
    return true;
  }
  const runs = alignGap(gap, rows);
  if (!runs) return false;
  const count = runs.reduce((sum, run) => sum + run.count, 0);
  // Top up Git's usual three context rows to four, preserving very short manual folds.
  const before = gap.edge === 'start' ? 0 : padding(patch, gap.id - 1, -1);
  const after = gap.edge === 'end' ? 0 : padding(patch, gap.id + 1, 1);
  const pad = count > before + after;
  const visible = open === 'all' ? Infinity : open.get(gap.id) ?? 0;
  let head = gap.edge === 'start' ? 0 : Math.min(visible + (pad ? before : 0), count);
  let tail = gap.edge === 'end' ? 0 : Math.min(visible + (pad ? after : 0), count - head);
  const fold = { ...gap, count };
  for (const run of runs) {
    if (!head) break;
    const shown = cropRun(run, 0, Math.min(head, run.count));
    result.push(shown);
    shrink(fold, shown, true);
    head -= shown.count;
  }
  const end: ContextRun[] = [];
  for (let i = runs.length - 1; tail > 0; i--) {
    const run = runs[i];
    const size = Math.min(tail, run.count);
    const shown = cropRun(run, run.count - size, size);
    end.push(shown);
    shrink(fold, shown, false);
    tail -= size;
  }
  if (fold.count) result.push(foldedLine(fold));
  while (end.length) result.push(end.pop()!);
  return true;
}

function appendLine({ result, rows }: Projection, entry: CodeLine, old: number, next: number) {
  const { line } = entry;
  if (line.oldLine !== undefined && line.oldLine !== old) return false;
  if (line.newLine !== undefined && (line.newLine !== next || (rows && rows.after[next - 1] !== line.text))) {
    return false;
  }
  if (line.oldLine !== undefined && rows?.before && rows.before[old - 1] !== line.text) {
    if (line.kind !== 'context' || old > rows.before.length || !sameContext(rows.before[old - 1], line.text)) {
      return false;
    }
    result.push({ rows, oldStart: old, newStart: next, count: 1, oldCount: 1, newCount: 1 });
  } else result.push(line.kind === 'remove' ? { ...entry, newBoundary: next } : entry);
  return true;
}

/** Derive both coordinates from the original hunks. Never renumber selectable patch rows. */
export function projectContext(patch: CodeLine[], source: ComparisonSource | undefined, open: Openings) {
  const lines = source?.text === undefined ? undefined : sourceLines(source.text);
  const length = source?.lines;
  const before = source?.before;
  if (length !== undefined && (!Number.isSafeInteger(length) || length < 0 || length > 100_000
    || (lines && lines.length !== length))) return;
  const result: Projection['result'] = [];
  const projection = { result, patch, rows: lines && { after: lines, before }, open };
  let old = 1;
  let next = 1;
  let started = false;
  let gaps = 0;
  for (const entry of patch) {
    const { line } = entry;
    if (line.kind === 'hunk') {
      const at = startOfHunk(line.text);
      if (!at || !Number.isSafeInteger(at.next) || !Number.isSafeInteger(at.old)
        || at.next < next || at.old < old || (length !== undefined && at.next > length + 1)
        || (before && at.old > before.length + 1)) return;
      if (at.next > next || at.old > old) {
        if (!insertGap(projection, { id: entry.offset, oldStart: old, newStart: next,
          oldCount: at.old - old, newCount: at.next - next, edge: started ? undefined : 'start' })) return;
        gaps++;
      }
      started = true;
      old = at.old;
      next = at.next;
      continue;
    }
    if (line.kind === 'meta') continue;
    if (!appendLine(projection, entry, old, next)) return;
    if (line.oldLine !== undefined) old++;
    if (line.newLine !== undefined) next++;
  }
  if (!started || (length !== undefined && next > length + 1) || (before && old > before.length + 1)) return;
  if (length !== undefined && (next <= length || (before && old <= before.length))) {
    const newCount = length - next + 1;
    if (!insertGap(projection, { id: patch.length, oldStart: old, newStart: next,
      oldCount: before ? before.length - old + 1 : newCount, newCount, edge: 'end' })) return;
    gaps++;
  }
  return { result, gaps, verified: !!lines };
}
