import type { CodeLine, Side } from './model';

export interface Coordinates {
  oldStart: number;
  newStart: number;
  oldCount: number;
  newCount: number;
}

export interface SourceRows {
  after: readonly string[];
  before?: readonly string[];
}

/** Paired lines or a run of ignored blanks present on only one side. */
export interface ContextRun extends Coordinates {
  rows: SourceRows;
  count: number;
}

const withoutSpaces = (text: string) => text.replace(/[ \t\v\f\r]/g, '');

export function sameContext(a: string, b: string) {
  return a === b || withoutSpaces(a) === withoutSpaces(b);
}

function pairing(old: string | undefined, next: string | undefined) {
  if (old !== undefined && next !== undefined && sameContext(old, next)) return 'paired';
  if (old !== undefined && !withoutSpaces(old)) return 'old';
  if (next !== undefined && !withoutSpaces(next)) return 'next';
}

/** A filtered hunk only identifies the endpoints. Even a gap with equal lengths can move a blank line. */
export function alignGap(gap: Coordinates, rows: SourceRows) {
  if (!rows.before) {
    if (gap.oldCount !== gap.newCount) return;
    return [{ ...gap, rows, count: gap.newCount }];
  }
  const runs: ContextRun[] = [];
  let old = gap.oldStart;
  let next = gap.newStart;
  const endOld = old + gap.oldCount;
  const endNew = next + gap.newCount;
  let previous: ReturnType<typeof pairing>;
  while (old < endOld || next < endNew) {
    const kind = pairing(old < endOld ? rows.before[old - 1] : undefined,
      next < endNew ? rows.after[next - 1] : undefined);
    if (!kind) return;
    if (previous !== kind) {
      runs.push({ rows, oldStart: old, newStart: next, oldCount: 0, newCount: 0, count: 0 });
      previous = kind;
    }
    const run = runs[runs.length - 1];
    if (kind !== 'next') { run.oldCount++; old++; }
    if (kind !== 'old') { run.newCount++; next++; }
    run.count++;
  }
  return runs;
}

export function cropRun(run: ContextRun, from: number, count: number): ContextRun {
  return {
    rows: run.rows, count,
    oldStart: run.oldStart + (run.oldCount ? from : 0), oldCount: run.oldCount ? count : 0,
    newStart: run.newStart + (run.newCount ? from : 0), newCount: run.newCount ? count : 0,
  };
}

/** Keep source spans compact until a pane actually needs to display their rows. */
export function contextRows(run: ContextRun, side: Side, start: number, end: number): CodeLine[] {
  const entries: CodeLine[] = [];
  for (let i = start; i < end; i++) {
    const oldLine = run.oldCount ? run.oldStart + i : undefined;
    const newLine = run.newCount ? run.newStart + i : undefined;
    const after = newLine ? run.rows.after[newLine - 1] : undefined;
    const before = oldLine ? run.rows.before?.[oldLine - 1] : undefined;
    const text = (side === 'left' ? before ?? after : after ?? before) ?? '';
    entries.push({ offset: -1, line: { kind: 'context', oldLine, newLine, text } });
  }
  return entries;
}
