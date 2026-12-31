import { blockSize, type Block, type Side } from './model';
import type { Fold } from './folding';

const OVERSCAN = 12;
const SMALL_FILE = 160;
const DEFAULT_HEIGHT = 22;

interface Section { block: Block; start: number; end: number }
export interface Viewport { first: number; end: number; above: number; below: number }

// A short folded preview can still contain six-digit line numbers. Avoid reading lazy side arrays here.
function lastLine(block: Block, side: Side) {
  const span = block.run ?? block.fold;
  const old = span ? span.oldStart + span.oldCount - 1 : block.left.at(-1)?.line.oldLine ?? 0;
  const next = span ? span.newStart + span.newCount - 1 : block.right.at(-1)?.line.newLine ?? 0;
  return side === 'left' ? old : side === 'right' ? next : Math.max(old, next);
}

/** A sparse set of measured wrap heights with a Fenwick tree for prefix sums. */
class ExtraHeights {
  private measured = new Map<number, number>();
  private sums: Float64Array;

  constructor(count: number) { this.sums = new Float64Array(count + 1); }

  update(row: number, extra: number) {
    const delta = extra - (this.measured.get(row) ?? 0);
    if (Math.abs(delta) < .01) return false;
    this.measured.set(row, extra);
    for (let i = row + 1; i < this.sums.length; i += i & -i) this.sums[i] += delta;
    return true;
  }

  before(row: number) {
    let sum = 0;
    for (let i = row; i > 0; i -= i & -i) sum += this.sums[i];
    return sum;
  }
}

/** Index by pane rows, not patch offsets. An insertion has no height at all on the left. */
export class DiffLayout {
  readonly sections: Section[] = [];
  readonly changes: Section[] = [];
  readonly folds = new Map<number, Section>();
  readonly total: number;
  readonly digits: number;
  private extra?: ExtraHeights;
  private line = DEFAULT_HEIGHT;
  private width = 0;
  private padding = 0;

  constructor(blocks: Block[], readonly side: Side) {
    let start = 0;
    let maxLine = 0;
    for (const block of blocks) {
      maxLine = Math.max(maxLine, lastLine(block, side));
      const end = start + blockSize(block, side);
      const section = { block, start, end };
      this.sections.push(section);
      if (block.change !== undefined) this.changes[block.change] = section;
      if (block.fold) this.folds.set(block.fold.id, section);
      start = end;
    }
    this.total = start;
    this.digits = String(maxLine).length;
  }

  resize(width: number, line: number, padding: number) {
    if (!line || (width === this.width && this.line === line && this.padding === padding)) return false;
    this.line = line;
    this.padding = padding;
    this.width = width;
    this.extra = undefined;
    return true;
  }

  measure(row: number, height: number) {
    if (!this.extra && height <= this.line + .01) return false;
    this.extra ??= new ExtraHeights(this.total);
    return this.extra.update(row, Math.max(0, height - this.line));
  }

  top(row: number) {
    return this.padding + this.line * row + (this.extra?.before(row) ?? 0);
  }

  rowAt(y: number) {
    if (!this.extra) return Math.max(0, Math.min(this.total, Math.floor((y - this.padding) / this.line)));
    let first = 0;
    let end = this.total;
    while (first < end) {
      const mid = (first + end) >>> 1;
      if (this.top(mid + 1) <= y) first = mid + 1;
      else end = mid;
    }
    return first;
  }

  window(scroll: number, height: number): Viewport {
    if (this.total <= SMALL_FILE) return { first: 0, end: this.total, above: 0, below: 0 };
    const top = Math.max(0, Math.min(scroll, this.top(this.total) - height));
    const first = Math.max(0, this.rowAt(top) - OVERSCAN);
    const end = Math.min(this.total, this.rowAt(top + height) + 1 + OVERSCAN);
    return { first, end, above: this.top(first) - this.padding, below: this.top(this.total) - this.top(end) };
  }

  private sectionAt(row: number) {
    let first = 0;
    let end = this.sections.length;
    while (first < end) {
      const mid = (first + end) >>> 1;
      if (this.sections[mid].end < row) first = mid + 1;
      else end = mid;
    }
    return first;
  }

  intersecting(first: number, end: number) {
    const result: Section[] = [];
    for (let i = this.sectionAt(first); i < this.sections.length; i++) {
      const section = this.sections[i];
      if (section.start >= end && section.start !== section.end) break;
      if (section.start > end) break;
      if (section.end > first || section.start === section.end) result.push(section);
    }
    return result;
  }

  /** A first full-source response can also change the padding of folds before the clicked one. */
  foldAnchor(fold: Fold) {
    const gap = this.folds.get(fold.id);
    if (gap) return gap.start;
    for (const { block: { run }, start, end } of this.sections) {
      if (!run) continue;
      const old = fold.oldStart - run.oldStart;
      const next = fold.newStart - run.newStart;
      if (old < 0 || next < 0 || old > run.oldCount || next > run.newCount) continue;
      const offset = Math.max(old, next);
      if (offset < run.count) return Math.min(end, start + offset);
    }
  }

  /** Map the viewport center through corresponding blocks, including zero-height and wrapped sides. */
  counterpart(y: number, other: DiffLayout) {
    const row = this.rowAt(y);
    const index = this.sectionAt(row + 1);
    const section = this.sections[index];
    const target = other.sections[index];
    if (!section || !target) return other.top(other.total);
    if (section.end - section.start === target.end - target.start) {
      const match = target.start + row - section.start;
      const fraction = (y - this.top(row)) / (this.top(row + 1) - this.top(row));
      return other.top(match) + fraction * (other.top(match + 1) - other.top(match));
    }
    const top = this.top(section.start);
    const fraction = (y - top) / (this.top(section.end) - top);
    return other.top(target.start) + fraction * (other.top(target.end) - other.top(target.start));
  }
}
