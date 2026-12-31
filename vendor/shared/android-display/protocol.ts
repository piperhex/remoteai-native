import type { ChatComputer } from '../remote-chat/devices';

export const ANDROID_DISPLAY = 'guiAndroidDisplayV1';

export type DeviceStatus = 'online' | 'offline' | 'unauthorized';
export interface AndroidDevice { serial: string; name: string; wifi: boolean; status: DeviceStatus }
export interface AndroidApp {
  package: string; name: string; version: string; icon: string; audio: boolean; removable?: boolean;
  supportsComputerInput?: boolean;
}
export interface AppPage {
  apps: AndroidApp[];
  total: number;
  /** Absent on display-only hosts. Null if the host cannot identify the active Android user. */
  packageUser?: number | null;
}
export type Codec = 'h264' | 'vp8';
export interface Size { width: number; height: number }
export interface DisplayConfig extends Size {
  dpi: number; fps: number; bitrate: number; fit: boolean; codec: Codec;
  computerInput?: boolean;
}
export interface Session {
  id: string; serial: string; app: AndroidApp; displayId: number; config: DisplayConfig; connected: boolean;
  /** The host saw a new phone connection between two snapshots of a lost session. */
  deviceReconnected?: boolean;
  /** Absent on hosts that reject two-finger input. */
  supportsPinch?: boolean;
}
export type AdbInstall = 'available' | 'downloading' | 'installing'
  | 'downloadFailed' | 'verificationFailed' | 'installFailed';
export interface HostState {
  devices: AndroidDevice[];
  sessions: Session[];
  deviceError?: string | null;
  /** Omitted on older hosts, unsupported platforms and computers with ADB already installed. */
  adbInstall?: AdbInstall;
}

export function installingAdb(status?: AdbInstall) {
  return status === 'downloading' || status === 'installing';
}
export interface Binding { id: string; binding: string }
export interface Reader extends Binding { sequence: number }
export interface Point extends Size { x: number; y: number }
export type Control =
  | { kind: 'key'; code: number; down: boolean; meta: number }
  | { kind: 'text'; text: string }
  | { kind: 'commit'; text: string }
  | ({ kind: 'touch'; action: 0 | 1 | 2 } & Point)
  | ({ kind: 'pinch'; action: 0 | 1 | 2; x2: number; y2: number } & Point)
  | ({ kind: 'scroll'; dx: number; dy: number } & Point);

export type DeviceAction =
  | { action: 'connect'; address: string }
  | { action: 'pair'; address: string; code: string }
  | { action: 'disconnect'; serial: string };

export type DisplayRequest =
  | { action: 'state' }
  | { action: 'installAdb' }
  | { action: 'apps'; serial: string; offset: number; refresh: boolean }
  | { action: 'beginInstall'; serial: string; user: number; size: number }
  | { action: 'writeInstall'; upload: string; offset: number; data: string }
  | { action: 'cancelInstall' | 'finishInstall'; upload: string }
  | { action: 'uninstall'; serial: string; user: number; package: string }
  | DeviceAction
  | { action: 'open'; serial: string; package: string; config: DisplayConfig }
  | { action: 'close'; id: string }
  | { action: 'restart'; id: string; config: DisplayConfig }
  | ({ action: 'resize'; id: string; fit: boolean } & Size)
  | { action: 'attach'; id: string; audio: boolean }
  | ({ action: 'detach' | 'reset' } & Binding)
  | ({ action: 'input'; events: Control[] } & Reader)
  | { action: 'read'; reader: Reader };

export type Reply<R extends DisplayRequest> =
  R extends { action: 'state' } ? HostState :
  R extends { action: 'apps' } ? AppPage :
  R extends { action: 'beginInstall' } ? { upload: string } :
  R extends { action: 'open' | 'restart' | 'resize' } ? Session :
  R extends { action: 'attach' } ? { binding: string } :
  R extends { action: 'input' } ? { editUnconfirmed: boolean } | null | void :
  R extends { action: 'read' } ? { data: string } : void;

export interface AndroidClient {
  watch?: import('../remote-chat/toolUpdates').WatchGuiTool;
  call: <R extends DisplayRequest>(request: R) => Promise<Reply<R>>;
  read: (reader: Reader) => Promise<Uint8Array>;
}

export function androidClient(call: AndroidClient['call'], raw?: AndroidClient['read'], watch?: AndroidClient['watch']): AndroidClient {
  return {
    call,
    ...(watch && { watch }),
    read: raw ?? (async reader => {
      const { data } = await call({ action: 'read', reader });
      const decoded = atob(data);
      const bytes = new Uint8Array(decoded.length);
      for (let index = 0; index < bytes.length; index++) bytes[index] = decoded.charCodeAt(index);
      return bytes;
    }),
  };
}

export type Source = { client: AndroidClient; issue?: never } | { client?: never; issue:
  'client.settings.chooseAComputer' | 'client.portManager.offline' | 'client.portManager.connecting'
  | 'client.androidDisplay.update' };

interface Connection { ready: boolean; androidDisplaySupported?: boolean; connectionIssue?: string }

/** Do not fall back to the local phone if the selected computer is offline or on an older release. */
export function remoteAndroidSource(device?: ChatComputer, state?: Connection, client?: AndroidClient): Source {
  if (!device) return { issue: 'client.settings.chooseAComputer' };
  if (!device.online || (!state?.ready && state?.connectionIssue)) return { issue: 'client.portManager.offline' };
  if (!state?.ready || !client) return { issue: 'client.portManager.connecting' };
  return state.androidDisplaySupported ? { client } : { issue: 'client.androidDisplay.update' };
}

/** Keep only non-repeatable lifecycle commands in the remote retry cache. Input and reads have sequence numbers. */
export function transientAndroidRequest(request: unknown) {
  return !!request && typeof request === 'object' && 'action' in request
    && ['state', 'apps', 'read', 'input', 'resize', 'reset', 'detach', 'writeInstall', 'cancelInstall']
      .includes(String(request.action));
}
