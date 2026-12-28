import { presentableDiff } from '@codemirror/merge';
import type { DiffLine } from '../../chat/diff';
import { parseFileChange } from '../../chat/diffParser';

export type Side = 'left' | 'right' | 'unified';
export type Tone = 'modified' | 'inserted' | 'deleted';

export interface CodeLine {
  line: DiffLine;
  peer?: DiffLine;
  /** The host accepts offsets in the original patch, including header and hunk lines. */
  offset: number;
}

export interface Block {
  start: number;
  left: CodeLine[];
  right: CodeLine[];
  unified: CodeLine[];
  change?: number;
  tone?: Tone;
  gap?: string;
}

/** A shared leading or trailing digit is still part of a changed number, e.g. 3000 → 8080. */
export function wordRanges(text: string, other: string) {
  if (text.length + other.length > 4_000) return;
  const ranges: { from: number; to: number }[] = [];
  for (const { fromA, toA } of presentableDiff(text, other, { scanLimit: 300, timeout: 10 })) {
    if (toA <= fromA) continue;
    let from = fromA;
    let to = toA;
    if (/\d/.test(text[from])) while (from && /\d/.test(text[from - 1])) from--;
    if (/\d/.test(text[to - 1])) while (to < text.length && /\d/.test(text[to])) to++;
    const last = ranges.at(-1);
    if (last && last.to >= from) last.to = Math.max(last.to, to);
    else ranges.push({ from, to });
  }
  return ranges;
}

function newBlock(start: number): Block {
  return { start, left: [], right: [], unified: [] };
}

function changeBlock(lines: CodeLine[], start: number, change: number) {
  const block = newBlock(start);
  block.change = change;
  block.unified = lines;
  block.left = lines.filter(item => item.line.kind === 'remove');
  block.right = lines.filter(item => item.line.kind === 'add');
  block.tone = !block.left.length ? 'inserted' : !block.right.length ? 'deleted' : 'modified';
  for (let index = 0; index < Math.min(block.left.length, block.right.length); index++) {
    block.left[index].peer = block.right[index].line;
    block.right[index].peer = block.left[index].line;
  }
  return block;
}

const contextLimit = 3;
const maxContextLines = 20_000;

/** Only fill gaps if all new-side lines match this exact working-tree snapshot. */
function fullContext(patch: CodeLine[], source: string): CodeLine[] | undefined {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (lines.length > maxContextLines) return;
  const result: CodeLine[] = [];
  let old = 1;
  let next = 1;
  const fill = (until: number) => {
    while (next < until) {
      const text = lines[next - 1];
      result.push({ offset: -1, line: { kind: 'context', text, oldLine: old++, newLine: next++ } });
    }
  };
  for (const entry of patch) {
    const { line } = entry;
    if (line.kind === 'hunk') {
      const parts = line.text.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (!parts) return;
      const left = Number(parts[1]) + Number(parts[2] === '0');
      const right = Number(parts[3]) + Number(parts[4] === '0');
      if (right > lines.length + 1 || right < next || left - old !== right - next) return;
      fill(right);
      continue;
    }
    if (line.kind === 'meta') continue;
    if (line.oldLine !== undefined && line.oldLine !== old++) return;
    if (line.newLine !== undefined && (line.newLine !== next || lines[next++ - 1] !== line.text)) return;
    result.push(entry);
  }
  fill(lines.length + 1);
  return result;
}

function gapBefore(text: string, previous: number) {
  const start = text.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
  if (!start) return previous ? '⋯' : undefined;
  const end = Number(start[1]) - Number(start[2] !== '0');
  if (end <= previous) return;
  return end === previous + 1 ? String(end) : (previous + 1) + ' … ' + end;
}

function organize(entries: CodeLine[]) {
  const blocks: Block[] = [];
  const changes: Block[] = [];
  let total = 0;
  let previous = 0;
  let pending: CodeLine[] = [];
  const flush = () => {
    if (!pending.length) return;
    const block = changeBlock(pending, total, changes.length);
    total += pending.length;
    changes.push(block);
    blocks.push(block);
    pending = [];
  };
  for (const item of entries) {
    const { line } = item;
    if (line.newLine !== undefined) previous = line.newLine;
    if (line.kind === 'meta') continue;
    if (line.kind === 'add' || line.kind === 'remove') { pending.push(item); continue; }
    flush();
    if (line.kind === 'hunk') {
      const gap = gapBefore(line.text, previous);
      if (gap) blocks.push({ ...newBlock(total++), gap });
      continue;
    }
    let context = blocks.at(-1);
    if (!context || context.tone || context.gap) { context = newBlock(total); blocks.push(context); }
    context.left.push(item);
    context.right.push(item);
    context.unified.push(item);
    total++;
  }
  flush();
  return { blocks, changes, total };
}

/** Metadata, binary notices and non-patch responses must stay readable even without code rows. */
export function buildComparison(path: string, text: string, source?: string) {
  const file = parseFileChange({ path, kind: { type: 'update' }, diff: text }, true);
  const entries = file.lines.map((line, offset) => ({ line, offset }));
  const hunks = entries.filter(item => item.line.kind === 'hunk');
  const last = entries.at(-1)?.line;
  const hasGaps = hunks.length > 1 || !!gapBefore(hunks[0]?.line.text ?? '', 0)
    || (last?.kind === 'context' && entries.slice(-contextLimit).every(item => item.line.kind === 'context'));
  const full = source === undefined || !hunks.length ? undefined : fullContext(entries, source);
  return { ...organize(full ?? entries), expanded: !!full, hasGaps, added: file.added, removed: file.removed,
    notes: file.lines.filter(line => line.kind === 'meta' && line.text.startsWith('\\')).map(line => line.text) };
}

export type Comparison = ReturnType<typeof buildComparison>;
