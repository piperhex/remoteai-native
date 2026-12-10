import { connectTerminal } from './connection';
import type { TerminalApi, TerminalEvent, TerminalInfo, TerminalSize } from './types';
import { ZmodemTransfer, type ZmodemOptions } from './zmodem';
import { isTerminalPath } from './pathLinks';

const MAX_BUFFER_BYTES = 512 * 1024;
const MAX_INPUT_CHARACTERS = 32 * 1024;
type Message = ({ type: 'ready' | 'resize' } & TerminalSize) | { type: 'input'; data: string }
  | { type: 'path'; path: string };

export function parseTerminalMessage(raw: string): Message | null {
  if (raw.length > MAX_INPUT_CHARACTERS * 6) return null;
  let value: Record<string, unknown>;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== 'object') return null;
  if (value.type === 'path' && typeof value.path === 'string' && isTerminalPath(value.path)) {
    return { type: 'path', path: value.path };
  }
  if (value.type === 'input' && typeof value.data === 'string' && value.data.length <= MAX_INPUT_CHARACTERS) {
    return { type: 'input', data: value.data };
  }
  if ((value.type === 'ready' || value.type === 'resize') && Number.isInteger(value.cols)
    && Number.isInteger(value.rows) && Number(value.cols) >= 1 && Number(value.cols) <= 500
    && Number(value.rows) >= 1 && Number(value.rows) <= 500) {
    return { type: value.type, cols: Number(value.cols), rows: Number(value.rows) };
  }
  return null;
}

/** Keep the remote shell and bounded scrollback when Android detaches a hidden modal's WebView. */
export function createTerminalBridge(options: {
  api: TerminalApi; cwd: string; emit: (event: TerminalEvent) => void; status: (message: string) => void;
  session?: TerminalInfo;
  zmodem?: Pick<ZmodemOptions, 'change' | 'file'>;
}) {
  let connection: ReturnType<typeof connectTerminal> | undefined;
  let attached = false;
  let disposed = false;
  const output: { data: number[]; grid?: TerminalSize }[] = [];
  let grid: TerminalSize | undefined;
  let bytes = 0;
  let exit: TerminalEvent | undefined;
  let connectionStatus: TerminalEvent | undefined;
  const displayEvent = (value: TerminalEvent) => {
    if (value.type === 'reset') { output.length = 0; bytes = 0; grid = undefined; }
    if (value.type === 'grid') grid = value.size;
    if (value.type === 'output') {
      const data = value.data.slice(-MAX_BUFFER_BYTES);
      if (data.length) output.push({ data, grid });
      bytes += data.length;
      while (bytes > MAX_BUFFER_BYTES) bytes -= output.shift()!.data.length;
    }
    if (value.type === 'exit') { exit = value; options.status('终端已结束，可以关闭后重新打开。'); }
    if (value.type === 'error') options.status(value.message);
    if (value.type === 'connection') {
      connectionStatus = value;
      options.status(value.connected ? '' : '连接中断，恢复后可继续使用。');
    }
    if (attached) options.emit(value);
  };
  const transfer = options.zmodem && options.session?.ssh && options.api.writeBinary
    ? new ZmodemTransfer({ ...options.zmodem,
      output: data => displayEvent({ type: 'output', data }),
      write: bytes => options.api.writeBinary!(options.session!.id, bytes),
      binaryMode: options.api.binaryMode
        ? (token, enabled) => options.api.binaryMode!(options.session!.id, token, enabled) : undefined }) : undefined;
  const event = (value: TerminalEvent) => {
    if (value.type === 'output' && transfer) { transfer.output(value.data); return; }
    if (value.type === 'reset' || value.type === 'exit' || (value.type === 'connection' && !value.connected)) {
      transfer?.disconnect();
    }
    displayEvent(value);
  };
  const receive = (raw: string) => {
    const value = parseTerminalMessage(raw);
    if (disposed || !value) return;
    if (value.type === 'ready') {
      attached = true;
      let previous: TerminalSize | undefined;
      for (const frame of output) {
        if (frame.grid && frame.grid !== previous) options.emit({ type: 'grid', size: frame.grid });
        previous = frame.grid;
        options.emit({ type: 'output', data: frame.data });
      }
      if (grid && grid !== previous) options.emit({ type: 'grid', size: grid });
      if (exit) options.emit(exit);
      if (connectionStatus && !exit) options.emit(connectionStatus);
      if (!connection) connection = connectTerminal({ ...options, size: value,
        onEvent: event, onReady: () => options.status(''), onError: options.status });
      else connection.resize(value);
    } else if (attached && value.type === 'input') {
      if (transfer?.busy) { if (value.data === '\x03') transfer.cancel(); return; }
      connection?.input(value.data);
    }
    else if (attached && value.type === 'resize') connection?.resize(value);
  };
  return { receive, transfer, detach: () => { attached = false; },
    dispose: () => {
      disposed = true; attached = false; transfer?.dispose(); connection?.dispose(); output.length = 0;
    } };
}
