import type { SshApi } from './ssh';

export interface TerminalSize { cols: number; rows: number }
export interface TerminalViewport { id: string; size: TerminalSize }
export interface TerminalInfo {
  id: string; cwd: string; shell: string; projectCwd?: string; ssh?: import('./ssh').SshRemote;
  sharedViewport?: boolean;
  npmScript?: string; npmScriptCwd?: string; exited?: boolean;
}
export interface TerminalLaunchOptions { npmScript?: string }
export interface TerminalAttachment extends TerminalInfo { detach?: () => void }
export type TerminalEvent = { type: 'output'; data: number[] }
  | { type: 'grid'; size: TerminalSize }
  | { type: 'exit'; code: number | null } | { type: 'error'; message: string }
  | { type: 'connection'; connected: boolean } | { type: 'reset' };
export interface TerminalRead {
  found: boolean;
  events: TerminalEvent[];
  cursor: number;
  truncated: boolean;
}
export interface TerminalApi {
  files?: import('./pathFiles').TerminalFiles;
  ssh?: SshApi;
  resolveLink?: import('./links').ResolveTerminalLink;
  openLinkOnHost?: (id: string, url: string) => Promise<void>;
  open: (cwd: string, size: TerminalSize, onEvent: (event: TerminalEvent) => void,
    options?: TerminalLaunchOptions) => Promise<TerminalAttachment>;
  write: (id: string, data: string) => Promise<void>;
  writeBinary?: (id: string, data: number[]) => Promise<void>;
  binaryMode?: (id: string, token: string, enabled: boolean) => Promise<void>;
  resize: (id: string, size: TerminalSize) => Promise<void>;
  close: (id: string) => Promise<void>;
  attach?: (info: TerminalInfo, size: TerminalSize, onEvent: (event: TerminalEvent) => void) => Promise<TerminalAttachment>;
  detach?: (id: string) => void;
}
