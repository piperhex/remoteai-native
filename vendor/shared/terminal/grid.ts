import type { Terminal } from '@xterm/xterm';
import type { TerminalSize } from './types';

const MAX_DIMENSION = 500;

/** The viewport requests space; only the host knows which grid produced the next bytes. */
export function createTerminalGrid(terminal: Terminal) {
  let viewport: TerminalSize | undefined;
  let followsHost = false;
  let finished = false;

  function fit(size: TerminalSize) {
    const cols = Math.max(2, Math.min(MAX_DIMENSION, size.cols));
    const rows = Math.max(1, Math.min(MAX_DIMENSION, size.rows));
    if (viewport?.cols === cols && viewport.rows === rows) return;
    viewport = { cols, rows };
    if (!followsHost) terminal.resize(cols, rows);
    return viewport;
  }

  function apply({ cols, rows }: TerminalSize) {
    if (finished || !Number.isInteger(cols) || !Number.isInteger(rows)
      || cols < 2 || cols > MAX_DIMENSION || rows < 1 || rows > MAX_DIMENSION) return;
    followsHost = true;
    // xterm parses writes asynchronously. A resize must stay between the two chunks
    // it separates, including when a single history read contains several resizes.
    terminal.write('', () => terminal.resize(cols, rows));
  }

  function finish() {
    finished = true;
    terminal.write('', () => {
      followsHost = false;
      if (viewport) terminal.resize(viewport.cols, viewport.rows);
    });
  }

  return { fit, apply, finish, reset: () => terminal.write('', () => terminal.reset()) };
}
