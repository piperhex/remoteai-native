import type { ILink, Terminal } from '@xterm/xterm';

const MAX_PATH_LENGTH = 4096;
const MAX_LOGICAL_LINE = 16384;
const TAP_TIMEOUT_MS = 500;
const TAP_DISTANCE_PX = 6;
const PATH_START = /[a-z]:[\\/]|\\\\[^\s\\]+\\|\/(?!\/)/ig;
const BOUNDARY = /[\s"'`(<\[=:]/;

export interface TerminalPath { path: string; start: number; end: number }

export function isTerminalPath(path: string) {
  return path.length <= MAX_PATH_LENGTH && !/[\u0000-\u001f]/.test(path)
    && /^(?:[a-z]:[\\/]|\\\\[^\\]+\\[^\\]+|\/(?!\/))/i.test(path);
}

/** Quoted paths retain spaces; build output also commonly leaves spaced filenames unquoted. */
export function terminalPaths(text: string): TerminalPath[] {
  const paths: TerminalPath[] = [];
  for (const match of text.matchAll(PATH_START)) {
    const start = match.index;
    if (start < (paths.at(-1)?.end ?? 0) || (start && !BOUNDARY.test(text[start - 1]))) continue;
    const quote = text[start - 1];
    const quoted = quote && /["'`]/.test(quote);
    let raw = text.slice(start).split(quoted ? quote : /["'`<>|\r\n]/, 1)[0];
    if (!quoted) {
      // A file extension ends a path before trailing build-log prose. Spaces before it belong to the filename.
      const file = /^[^\r\n]*?\.[a-z0-9]{1,12}(?=\s|$)/i.exec(raw);
      raw = file?.[0] ?? raw.split(/\s/, 1)[0];
      raw = raw.replace(/[.,;:!?]+$/, '').replace(/\)$/, value => raw.includes('(') ? value : '')
        .replace(/\]$/, value => raw.includes('[') ? value : '');
    }
    raw = raw.replace(/(?::\d+(?::\d+)?|\(\d+(?:,\d+)?\)|#L\d+(?:C\d+)?)$/, '');
    const path = /^[a-z]:/i.test(raw) ? raw.replace(/\\{2,}/g, '\\') : raw;
    if (isTerminalPath(path)) paths.push({ path, start, end: start + raw.length });
  }
  return paths;
}

function logicalLine(terminal: Terminal, row: number) {
  const buffer = terminal.buffer.active;
  let first = row;
  const maxRows = Math.ceil(MAX_LOGICAL_LINE / terminal.cols);
  while (first > 0 && row - first < maxRows && buffer.getLine(first)?.isWrapped) first--;
  let text = '';
  const cells: { x: number; y: number }[] = [];
  for (let y = first; y < buffer.length && y - first < maxRows; y++) {
    const line = buffer.getLine(y);
    if (!line || (y > first && !line.isWrapped)) break;
    const wrapped = buffer.getLine(y + 1)?.isWrapped;
    const length = wrapped ? terminal.cols : line.translateToString(true).length;
    let characters = 0;
    for (let x = 0; x < terminal.cols && (wrapped || characters < length); x++) {
      const cell = line.getCell(x);
      if (!cell || cell.getWidth() === 0) continue;
      // A wide glyph wraps before the last empty cell; that padding is not part of the printed path.
      if (wrapped && x === terminal.cols - 1 && !cell.getChars()
        && buffer.getLine(y + 1)?.getCell(0)?.getWidth() === 2) continue;
      const value = cell.getChars() || ' ';
      text += value; characters += value.length;
      for (let i = 0; i < value.length; i++) cells.push({ x: x + 1, y: y + 1 });
    }
  }
  return { text, cells };
}

export function terminalPathLinks(terminal: Terminal, row: number, open: (path: string) => void): ILink[] {
  const { text, cells } = logicalLine(terminal, row - 1);
  return terminalPaths(text).flatMap(path => {
    const start = cells[path.start]; const end = cells[path.end - 1];
    if (!start || !end || row < start.y || row > end.y) return [];
    const width = terminal.buffer.active.getLine(end.y - 1)?.getCell(end.x - 1)?.getWidth() ?? 1;
    return [{ text: path.path, range: { start, end: { ...end, x: end.x + Math.max(1, width) - 1 } },
      activate: (event: MouseEvent) => { event.preventDefault(); open(path.path); } }];
  });
}

/** Use public buffer coordinates so wrapped lines and wide Unicode cells have the same hit targets. */
export function bindTerminalPathLinks(terminal: Terminal, open: (path: string) => void) {
  const provider = terminal.registerLinkProvider({ provideLinks: (row, callback) => {
    callback(terminalPathLinks(terminal, row, open));
  } });
  const element = terminal.element!;
  let touch: { x: number; y: number; time: number } | undefined;
  let tapped: { path: string; time: number } | undefined;
  const down = (event: PointerEvent) => {
    tapped = undefined;
    touch = event.pointerType === 'touch' ? { x: event.clientX, y: event.clientY, time: Date.now() } : undefined;
  };
  const up = (event: PointerEvent) => {
    const start = touch; touch = undefined;
    if (!start || Date.now() - start.time > TAP_TIMEOUT_MS
      || Math.hypot(event.clientX - start.x, event.clientY - start.y) > TAP_DISTANCE_PX) return;
    const bounds = element.querySelector('.xterm-screen')?.getBoundingClientRect();
    if (!bounds || !bounds.width || !bounds.height) return;
    const x = Math.floor((event.clientX - bounds.x) / bounds.width * terminal.cols) + 1;
    const y = Math.floor((event.clientY - bounds.y) / bounds.height * terminal.rows) + 1;
    if (x < 1 || x > terminal.cols || y < 1 || y > terminal.rows) return;
    const row = y + terminal.buffer.active.viewportY;
    const link = terminalPathLinks(terminal, row, open).find(({ range }) =>
      (row > range.start.y || x >= range.start.x) && (row < range.end.y || x <= range.end.x));
    if (link) tapped = { path: link.text, time: Date.now() };
  };
  const click = (event: MouseEvent) => {
    const target = tapped; tapped = undefined;
    if (!target || Date.now() - target.time > TAP_TIMEOUT_MS) return;
    // Open after the synthesized click: opening on pointerup lets that click dismiss the new drawer's mask.
    event.preventDefault(); event.stopImmediatePropagation(); open(target.path);
  };
  const cancel = () => { touch = undefined; tapped = undefined; };
  element.addEventListener('pointerdown', down);
  element.addEventListener('pointerup', up);
  element.addEventListener('pointercancel', cancel);
  element.addEventListener('click', click, true);
  return () => {
    provider.dispose();
    element.removeEventListener('pointerdown', down); element.removeEventListener('pointerup', up);
    element.removeEventListener('pointercancel', cancel);
    element.removeEventListener('click', click, true);
  };
}
