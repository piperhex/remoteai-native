import type { GitCommit } from './gitTypes';

export const GRAPH_ROW_HEIGHT = 48;
export const GRAPH_LANE_WIDTH = 16;
const HALF_ROW = GRAPH_ROW_HEIGHT / 2;
const MIN_LANES = 4;
const LONG_EDGE = 30;
const CURRENT_COLOR = '#589d42';
const COLORS = ['#3d799f', '#ab743a', '#34987e', '#9871b6', '#b75e65', '#797dc5', '#a38838'];

export interface GraphLine { x1: number; y1: number; x2: number; y2: number; color: string }
export interface GraphArrow { x: number; color: string; up: boolean; target: string }
export interface GraphRow {
  commit: GitCommit;
  x: number;
  width: number;
  color: string;
  lines: GraphLine[];
  arrows: GraphArrow[];
  current: boolean;
}
interface Track { rank: number; color: string; current: boolean }
interface Point { row: number; x: number; track: Track }
interface Node extends Point { hash: string; parents: Node[]; first?: Node; head: boolean }
interface Segment { from: Point; to: Point; color: string }
interface Stub { point: Point; up: boolean; target: string }
interface Layout { levels: Point[][]; segments: Segment[]; stubs: Stub[]; longEdges: boolean }
interface GraphOptions { longEdges?: boolean; pendingParents?: boolean }

export function hasHead(commit: GitCommit) {
  return commit.decorations?.some(ref => ref.kind === 'head')
    ?? commit.refs.some(ref => ref === 'HEAD' || ref.startsWith('HEAD -> '));
}

function node(hash: string, row: number, head = false): Node {
  return { hash, row, head, parents: [], x: 0, track: { rank: -1, current: false, color: '' } };
}

function graphNodes(commits: GitCommit[], pending: boolean) {
  const nodes = commits.map((commit, index) => node(commit.hash, index, hasHead(commit)));
  const key = (commit: GitCommit, hash: string) => `${commit.repository ?? ''}:${hash}`;
  const byId = new Map(commits.map((commit, index) => [key(commit, commit.hash), nodes[index]]));
  commits.forEach((commit, index) => {
    for (const hash of commit.parents) {
      const id = key(commit, hash);
      if (pending && !byId.has(id)) byId.set(id, node(hash, commits.length));
      const parent = byId.get(id);
      if (!parent || parent.row <= index) continue;
      nodes[index].parents.push(parent);
      if (hash === commit.parents[0]) nodes[index].first = parent;
    }
  });
  return nodes;
}

/** Merged branches keep their own track up to the first previously visited ancestor. */
function visit(tip: Node, rank: number) {
  const stack = [tip];
  while (stack.length) {
    let next = stack.pop();
    if (!next || next.track.rank >= 0) continue;
    const track = { rank: rank++, current: tip.head, color: next.head ? CURRENT_COLOR : '' };
    while (next && next.track.rank < 0) {
      next.track = track;
      const start = next.first ? 1 : 0;
      for (let index = next.parents.length - 1; index >= start; index--) {
        stack.push(next.parents[index]);
      }
      next = next.first;
    }
  }
  return rank;
}

function assignTracks(nodes: Node[]) {
  // Visit HEAD first even if newer remote tips precede it. Assign the palette in visible row order.
  let rank = 0;
  for (const entry of nodes) if (entry.head) rank = visit(entry, rank);
  for (const entry of nodes) if (entry.track.rank < 0) rank = visit(entry, rank);
  let color = 0;
  for (const entry of nodes) {
    if (!entry.track.color) entry.track.color = COLORS[color++ % COLORS.length];
  }
  for (const entry of nodes) {
    for (const parent of entry.parents) {
      if (!parent.track.color) parent.track.color = COLORS[color++ % COLORS.length];
    }
  }
}

function through(layout: Layout, row: number, track: Track): Point {
  const point = { row, x: 0, track };
  layout.levels[row].push(point);
  return point;
}

function connect(layout: Layout, from: Node, to: Node, track: Track) {
  const { color } = track;
  const pending = to.row === layout.levels.length - 1;
  if (!layout.longEdges && to.row - from.row > LONG_EDGE) {
    const down = through(layout, from.row + 1, track);
    layout.segments.push({ from, to: down, color });
    layout.stubs.push({ point: down, up: false, target: to.hash });
    if (pending) return;
    const up = through(layout, to.row - 1, track);
    layout.segments.push({ from: up, to, color });
    layout.stubs.push({ point: up, up: true, target: from.hash });
    return;
  }
  if (pending && !layout.levels[to.row].includes(to)) layout.levels[to.row].push(to);
  let start: Point = from;
  for (let row = from.row + 1; row < to.row; row++) {
    const point = through(layout, row, track);
    layout.segments.push({ from: start, to: point, color });
    start = point;
  }
  layout.segments.push({ from: start, to, color });
}

function position(nodes: Node[], longEdges: boolean) {
  // Each level is a row center. The last level contains only continuations into the next page.
  const levels: Point[][] = nodes.map(entry => [entry]);
  levels.push([]);
  const layout: Layout = { levels, segments: [], stubs: [], longEdges };
  nodes.forEach(entry => entry.parents.forEach(parent =>
    connect(layout, entry, parent, parent === entry.first ? entry.track : parent.track)));
  let lanes = MIN_LANES;
  for (const points of levels) {
    points.sort((left, right) => left.track.rank - right.track.rank);
    points.forEach((point, index) => { point.x = (index + .5) * GRAPH_LANE_WIDTH; });
    lanes = Math.max(lanes, points.length);
  }
  return { ...layout, width: (lanes + .5) * GRAPH_LANE_WIDTH };
}

function draw(rows: GraphRow[], layout: Layout) {
  // Split at the shared row boundary so diagonal strokes meet even when the host scales row height.
  for (const { from, to, color } of layout.segments) {
    const mid = (from.x + to.x) / 2;
    rows[from.row].lines.push({ x1: from.x, y1: HALF_ROW, x2: mid, y2: GRAPH_ROW_HEIGHT, color });
    rows[to.row]?.lines.push({ x1: mid, y1: 0, x2: to.x, y2: HALF_ROW, color });
  }
  for (const { point, up, target } of layout.stubs) {
    const { x, track, row } = point;
    const color = track.color;
    rows[row].lines.push({ x1: x, y1: HALF_ROW, x2: x, y2: up ? 6 : GRAPH_ROW_HEIGHT - 6, color });
    rows[row].arrows.push({ x, color, up, target });
  }
}

export function gitGraph(commits: GitCommit[], options: GraphOptions = {}) {
  const nodes = graphNodes(commits, options.pendingParents ?? true);
  assignTracks(nodes);
  const layout = position(nodes, options.longEdges ?? false);
  const rows: GraphRow[] = nodes.map(({ row, x, track }) => ({
    commit: commits[row], x, color: track.color, width: layout.width, lines: [], arrows: [],
    current: commits[row].onCurrentBranch ?? track.current,
  }));
  draw(rows, layout);
  return { rows, width: layout.width };
}
