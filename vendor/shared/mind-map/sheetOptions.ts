import type { MapTopic } from './model';
import { MIND_MAP_FIELDS } from '../chat/mindMapLimits';

const invalid = () => new Error('client.mindMap.invalid');
const keyPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const colorPattern = /^#[\da-f]{6}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const limit = MIND_MAP_FIELDS.mindMapNodeLimit.max;

type RecordValue = Record<string, unknown>;
function record(value: unknown): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as RecordValue;
}
function list(value: unknown) {
  if (!Array.isArray(value) || value.length > limit) throw invalid();
  return value as unknown[];
}
function string(value: unknown, max = 16384) {
  if (typeof value !== 'string' || value.length > max) throw invalid();
  return value;
}
function key(value: unknown) {
  const id = string(value, 100);
  if (!keyPattern.test(id)) throw invalid();
  return id;
}
function number(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw invalid();
  return value;
}
const range = (min: number, max: number) => (value: unknown) => number(value, min, max);
const oneOf = (...values: string[]) => (value: unknown) => {
  if (!values.includes(string(value, 64))) throw invalid();
  return String(value);
};
const pattern = (exp: RegExp) => (value: unknown) => {
  if (!exp.test(string(value, 16))) throw invalid();
  return String(value);
};
function flag(value: unknown) {
  if (typeof value !== 'boolean') throw invalid();
  return value;
}

type Schema = Record<string, (value: unknown) => unknown>;
function fields<T extends Schema>(source: unknown, schema: T) {
  const raw = record(source);
  const result: RecordValue = {};
  for (const [name, read] of Object.entries(schema)) {
    if (raw[name] !== undefined) result[name] = read(raw[name]);
  }
  return result as { [K in keyof T]?: ReturnType<T[K]> };
}

const color = pattern(colorPattern);
// The native host has a partial URL implementation. Check the scheme and authority without relying on
// URL.username, URL.protocol or other getters that throw there. The editor parses the URL before saving.
function webLink(value: unknown) {
  const text = string(value, 2048);
  const host = /^https?:\/\/([^/?#]+)/i.exec(text)?.[1];
  if (!host || /[@%]/.test(host) || /[\\\s\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(text)) throw invalid();
  return text;
}
const font = oneOf('system', 'serif', 'mono', 'rounded', 'sans');
const stroke = oneOf('solid', 'dashed', 'dotted');
const branch = {
  route: oneOf('curve', 'elbow', 'straight', 'step', 'arc'), stroke, thickness: range(1, 10),
  end: oneOf('none', 'dot', 'arrow', 'square'), branchColor: color, rainbow: flag,
};
const canvas = {
  ...branch, font, background: color, grid: flag, freeLayout: flag, compact: flag, equalWidth: flag, notes: flag,
  balance: flag,
  palette: oneOf('azure', 'jade', 'violet', 'ember', 'mono'), watermark: value => string(value, 128),
  pitch: oneOf('list', 'step', 'topic'), aspect: oneOf('auto', 'wide', 'classic'), followColor: flag,
  slides: oneOf('center', 'left', 'columns'), spacing: range(0.5, 3),
} satisfies Schema;
const appearance = {
  ...branch, font, size: range(8, 96), weight: range(100, 900), text: color, italic: flag,
  underline: flag, strike: flag, align: oneOf('left', 'center', 'right'),
  transform: oneOf('none', 'uppercase', 'lowercase', 'capitalize'),
  shape: oneOf('round', 'box', 'pill', 'ellipse', 'line', 'none'),
  fill: color, transparent: flag, outline: color, border: stroke, borderWidth: range(0, 12), width: range(40, 1200),
};
const details = {
  style: value => fields(value, appearance), note: value => string(value, 8192),
  labels: value => list(value).map(label => string(label, 128)), marker: value => string(value, 24),
  todo: flag, start: pattern(datePattern), due: pattern(datePattern), progress: range(0, 100),
  assignee: value => string(value, 100), predecessor: key, hideTask: flag,
  duration: range(0, 36500), callout: value => string(value, 512), equation: value => string(value, 1024),
  link: webLink, target: key, sticker: value => string(value, 32),
  illustration: oneOf('mountain', 'sunrise', 'planet', 'forest', 'harbor', 'city'),
  slide: flag, listSlide: flag, priority: range(1, 9), numbering: flag,
  x: range(-100000, 100000), y: range(-100000, 100000),
  offsetX: range(-100000, 100000), offsetY: range(-100000, 100000),
} satisfies Schema;
const point = (value: unknown) => {
  const p = record(value);
  return { x: number(p.x, -100000, 100000), y: number(p.y, -100000, 100000) };
};
const arrowStyle = { stroke: color, labelColor: color, strokeWidth: range(1, 10),
  strokeDasharray: oneOf('none', '6 4', '2 3') };

function annotations(sheet: RecordValue, ids: Set<string>, root: MapTopic) {
  const seen = new Set<string>();
  const ref = (value: unknown) => {
    const id = key(value);
    if (!ids.has(id)) throw invalid();
    return id;
  };
  const info = (item: RecordValue) => {
    const id = key(item.id);
    if (seen.has(id)) throw invalid();
    seen.add(id);
    return { id, label: string(item.label, 1024) };
  };
  const arrows = list(sheet.arrows ?? []).map(value => {
    const item = record(value);
    const from = ref(item.from), to = ref(item.to);
    if (from === to) throw invalid();
    return { ...info(item), from, to, ...fields(item, { bidirectional: flag, delta1: point, delta2: point,
      style: input => fields(input, arrowStyle) }) };
  });
  const available = new Set(root.children?.map(child => child.id));
  const groups = list(sheet.groups ?? []).map(value => {
    const item = record(value);
    const members = [...new Set(list(item.members).map(ref))];
    if (!members.length) throw invalid();
    const kind = oneOf('summary', 'boundary', 'zone')(item.kind);
    const subtopics = list(item.subtopics ?? []).map(ref);
    for (const child of subtopics) {
      if (kind !== 'summary' || members.includes(child) || !available.delete(child)) throw invalid();
    }
    return { ...info(item), members, kind, ...(subtopics.length && { subtopics }),
      ...fields(item, { color, stroke, fill: color, thickness: range(1, 10) }) };
  });
  return { arrows, groups };
}

// A task can depend on one earlier task in the same sheet. Follow chains iteratively so even a
// workbook with thousands of siblings can be validated without exhausting the call stack.
function validatePredecessors(marks: { id: string; predecessor?: string }[], ids: Set<string>) {
  const links = new Map(marks.map(mark => [mark.id, mark.predecessor]));
  const complete = new Set<string>();
  for (const mark of marks) {
    if (!mark.predecessor || complete.has(mark.id)) continue;
    const path = new Set<string>();
    let next: string | undefined = mark.id;
    while (next && !complete.has(next)) {
      if (path.has(next) || !ids.has(next)) throw invalid();
      path.add(next);
      next = links.get(next);
    }
    path.forEach(id => complete.add(id));
  }
}

export function sheetOptions(value: unknown, root: MapTopic, ids: Set<string>) {
  const sheet = record(value);
  const seen = new Set<string>();
  const marks = list(sheet.marks ?? []).map(entry => {
    const item = record(entry);
    const id = key(item.id);
    if (!ids.has(id) || seen.has(id)) throw invalid();
    seen.add(id);
    return { id, ...fields(item, details) };
  });
  validatePredecessors(marks, ids);
  return { name: string(sheet.name, 128), layout: oneOf('both', 'right', 'left', 'down')(sheet.layout),
    canvas: fields(sheet.canvas ?? {}, canvas), marks, ...annotations(sheet, ids, root) };
}

export function sheetRecords(value: unknown) {
  const sheets = list(value).map(record);
  if (!sheets.length) throw invalid();
  return sheets;
}
