import { presentableDiff } from '@codemirror/merge';
import { contextRows, type ContextRun } from './contextRows';
import { projectContext, sourceLines, foldRange, type ComparisonSource, type Fold, type Openings } from './folding';
import type { DiffLine } from '../../chat/diff';
import { parseFileChange } from '../../chat/diffParser';

export type Side = 'left' | 'right' | 'unified';
export type Tone = 'modified' | 'inserted' | 'deleted';

export interface CodeLine {
  line: DiffLine;
  peer?: DiffLine;
  fold?: Fold;
  /** Position in the editable file for a deletion with no corresponding new row. */
  newBoundary?: number;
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
  fold?: Fold;
  run?: ContextRun;
}

// Full readers (e.g. reconstructing a small editor document) can still ask for a side.
// Layout and rendering must use blockSize / blockRows to avoid materializing offscreen context.
function contextBlock(start: number, run: ContextRun): Block {
  return {
    start, run,
    get left() { return contextRows(run, 'left', 0, run.oldCount); },
    get right() { return contextRows(run, 'right', 0, run.newCount); },
    get unified() { return contextRows(run, 'unified', 0, run.count); },
  };
}

export function blockSize(block: Block, side: Side) {
  if (block.fold) return 1;
  const { run } = block;
  if (!run) return block[side].length;
  if (side === 'left') return run.oldCount;
  return side === 'right' ? run.newCount : run.count;
}

export function blockRows(block: Block, side: Side, first: number, end: number) {
  return block.run ? contextRows(block.run, side, first, end) : block[side].slice(first, end);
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

// Prefer the more similar edge when a change also introduces or removes adjacent rows.
// Compare a bounded prefix and suffix so pairing stays linear in the number of changed rows.
function similarity(left: CodeLine, right: CodeLine) {
  const a = left.line.text.trim();
  const b = right.line.text.trim();
  const limit = Math.min(a.length, b.length, 128);
  let prefix = 0;
  let suffix = 0;
  while (prefix < limit && a[prefix] === b[prefix]) prefix++;
  while (suffix < limit - prefix && a.at(-1 - suffix) === b.at(-1 - suffix)) suffix++;
  return prefix + suffix;
}

function pairLines(left: CodeLine[], right: CodeLine[]) {
  let start = 0;
  let end = Math.min(left.length, right.length);
  const leftExtra = left.length - end;
  const rightExtra = right.length - end;
  while (start < end) {
    const lastLeft = end + leftExtra - 1;
    const lastRight = end + rightExtra - 1;
    const fromEnd = left.length !== right.length
      && similarity(left[lastLeft], right[lastRight]) > similarity(left[start], right[start]);
    const a = left[fromEnd ? lastLeft : start];
    const b = right[fromEnd ? lastRight : start];
    a.peer = b.line;
    b.peer = a.line;
    if (fromEnd) end--;
    else start++;
  }
}

function changeBlock(lines: CodeLine[], start: number, change: number) {
  const block = newBlock(start);
  block.change = change;
  block.unified = lines;
  block.left = lines.filter(item => item.line.kind === 'remove');
  block.right = lines.filter(item => item.line.kind === 'add');
  block.tone = !block.left.length ? 'inserted' : !block.right.length ? 'deleted' : 'modified';
  pairLines(block.left, block.right);
  return block;
}

function organize(entries: (CodeLine | ContextRun)[]) {
  const blocks: Block[] = [];
  const changes: Block[] = [];
  let total = 0;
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
    if ('rows' in item) {
      flush();
      blocks.push(contextBlock(total, item));
      total += item.count;
      continue;
    }
    const { line } = item;
    if (line.kind === 'meta') continue;
    if (line.kind === 'add' || line.kind === 'remove') { pending.push(item); continue; }
    flush();
    if (line.kind === 'hunk') {
      if (item.fold) blocks.push({ ...newBlock(total++), gap: foldRange(item.fold), fold: item.fold });
      continue;
    }
    let context = blocks.at(-1);
    if (!context || context.tone || context.gap || context.run) { context = newBlock(total); blocks.push(context); }
    context.left.push(item);
    context.right.push(item);
    context.unified.push(item);
    total++;
  }
  flush();
  return { blocks, changes, total };
}

export function editLine(target?: Block) {
  const removed = target?.left[0];
  return target?.right[0]?.line.newLine ?? removed?.newBoundary ?? removed?.line.oldLine ?? 1;
}

/** Metadata, binary notices and non-patch responses must stay readable even without code rows. */
export function buildComparison(path: string, text: string, source?: string | ComparisonSource,
  open: Openings = 'all') {
  const file = parseFileChange({ path, kind: { type: 'update' }, diff: text }, true);
  const entries = file.lines.map((line, offset) => ({ line, offset }));
  const data = typeof source === 'string' ? { text: source, lines: sourceLines(source).length } : source;
  // Large contexts require a host-provided line count. Keep their source spans lazy.
  const snapshot = typeof source === 'string' && data && data.lines > 20_000 ? undefined : data;
  const projection = projectContext(entries, snapshot, open) ?? projectContext(entries, undefined, open);
  const model = organize(projection?.result ?? entries);
  const verified = !!projection?.verified;
  // A final missing-newline marker does not consume any of Git's three context rows.
  const end = entries.length - Number(entries.at(-1)?.line.kind === 'meta');
  const possibleTail = (!snapshot || !!snapshot.filteredPreview) && end >= 3
    && entries.slice(end - 3, end).every(item => item.line.kind === 'context');
  const hasGaps = !!projection?.gaps || possibleTail;
  const expanded = verified && !model.blocks.some(block => block.fold);
  return { ...model, expanded, verified, hasGaps, added: file.added, removed: file.removed,
    notes: file.lines.filter(line => line.kind === 'meta' && line.text.startsWith('\\')).map(line => line.text) };
}

export type Comparison = ReturnType<typeof buildComparison>;
