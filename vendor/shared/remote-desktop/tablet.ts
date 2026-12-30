import { chatPhones, type ChatComputer } from '../remote-chat/devices';
import { object } from '../remote-chat/protocol';

export function tabletHostPlatform(value: string) {
  switch (value.trim().toLowerCase()) {
    case 'windows': case 'win32': return 'windows';
    case 'macos': case 'darwin': case 'macintel': return 'macos';
    default: return undefined;
  }
}

export function tabletHosts(devices: readonly ChatComputer[]) {
  return devices.filter(device => device.online && tabletHostPlatform(device.platform));
}

export type TabletPolicy = 'auto' | 'usb' | 'lan';
export type TabletRoute = Exclude<TabletPolicy, 'auto'>;
export const tabletPolicies = [
  { key: 'auto', label: 'client.tabletDisplay.auto', hint: 'client.tabletDisplay.autoHint' },
  { key: 'usb', label: 'client.tabletDisplay.usbOnly', hint: 'client.tabletDisplay.usbHint' },
  { key: 'lan', label: 'client.tabletDisplay.lanOnly', hint: 'client.tabletDisplay.lanHint' },
] as const;
export interface TabletMode { width: number; height: number; fps: number }
export interface TabletSelection {
  deviceId: string;
  policy: TabletPolicy;
  mode: TabletMode;
}

export function orientTablet(mode: TabletMode, landscape: boolean): TabletMode {
  if ((mode.width >= mode.height) === landscape) return mode;
  return { width: mode.height, height: mode.width, fps: mode.fps };
}

export function tabletTargets(phones: readonly ChatComputer[]) {
  return chatPhones(phones).filter(device => device.online);
}

export type TabletState = 'waiting' | 'connecting' | 'connected' | 'paused' | 'reconnecting' | 'ended';
export interface TabletStatus {
  deviceId?: string;
  name?: string;
  policy?: TabletPolicy;
  state: TabletState;
  route?: TabletRoute | null;
  mode?: TabletMode | null;
  codec?: 'h264' | 'h265' | null;
  fps?: number;
  hz?: number;
  received?: number | null;
  decoded?: number;
  decodeMs?: number | null;
  decodePending?: number | null;
  bitrate?: number;
  pending?: number;
  /** Absent for receivers that cannot change the floating controls during a session. */
  toolsVisible?: boolean;
  canRefresh?: boolean;
  error?: string | null;
}

/** A one-session secret delivered privately by the encrypted same-account connection.
 * Only the native receiver consumes it. Never persist it or include it in diagnostics. */
export interface TabletStream {
  id: string;
  offer: {
    version: 1; policy: TabletPolicy; token: string; certSha256: string;
    usbPort?: number | null; lan: string[]; expiresAt: number;
    /** Older offers without a platform came from Windows. */
    platform?: 'windows' | 'macos';
    /** A receiver may request cursor images only when the host offers them. */
    cursorShape?: boolean;
  };
}

export interface TabletCapabilities { model: string; displayName?: string; modes: TabletMode[] }
export const TABLET_RECEIVER = 'tabletDisplayV1';
export type TabletCommand =
  | { action: 'inspect'; deviceId: string }
  | ({ action: 'connect' } & TabletSelection)
  | { action: 'overview' }
  | { action: 'refresh'; deviceId: string }
  | { action: 'tools'; deviceId: string; visible: boolean }
  | { action: 'disconnect'; deviceId: string };

export interface TabletOperations {
  inspect(deviceId: string): Promise<TabletCapabilities>;
  connect(selection: TabletSelection): Promise<TabletStatus>;
  overview(): Promise<TabletStatus>;
  refresh(deviceId: string): Promise<void>;
  setToolsVisible(deviceId: string, visible: boolean): Promise<TabletStatus>;
  disconnect(deviceId: string): Promise<void>;
}

export type TabletCall = <T>(request: TabletCommand) => Promise<T>;

export function tabletOperations(call: TabletCall): TabletOperations {
  return {
    inspect: deviceId => call({ action: 'inspect', deviceId }),
    connect: selection => call({ ...selection, action: 'connect' }),
    overview: () => call({ action: 'overview' }),
    refresh: deviceId => call({ action: 'refresh', deviceId }),
    setToolsVisible: (deviceId, visible) => call({ action: 'tools', deviceId, visible }),
    disconnect: deviceId => call({ action: 'disconnect', deviceId }),
  };
}

export function tabletMode(value: unknown): TabletMode {
  const mode = value as TabletMode | undefined;
  const dimension = (n: number) => Number.isInteger(n) && n >= 320 && n <= 4096 && n % 2 === 0;
  if (!mode || !dimension(mode.width) || !dimension(mode.height) || mode.width * mode.height > 4096 * 2304
    || !Number.isInteger(mode.fps) || mode.fps < 24 || mode.fps > 144) {
    throw new Error('client.tabletDisplay.modeError');
  }
  return { width: mode.width, height: mode.height, fps: mode.fps };
}

export function sameTabletMode(a: TabletMode, b: TabletMode) {
  return a.width === b.width && a.height === b.height && a.fps === b.fps;
}

export function tabletCapabilities(value: unknown): TabletCapabilities {
  const { model, modes, displayName } = object(value);
  if (typeof model !== 'string' || !model.trim() || model.length > 128 || !Array.isArray(modes)
    || modes.length < 1 || modes.length > 8) throw new Error('client.tabletDisplay.modeError');
  const supported = modes.map(tabletMode).sort((a, b) => b.width * b.height - a.width * a.height || b.fps - a.fps);
  const name = typeof displayName === 'string' ? displayName.trim().slice(0, 120) : undefined;
  return {
    model, ...(name && { displayName: name }),
    modes: supported.filter((mode, i) => !i || !sameTabletMode(mode, supported[i - 1])),
  };
}

const errors = ['unsupported', 'modeError', 'driver', 'lost', 'invalid', 'denied', 'noUsb', 'noLan',
  'macPermissions', 'macVersion', 'macDisplay', 'service', 'adbMissing',
  'busy', 'ended', 'checkUsb', 'notReady', 'noTablet', 'refreshFailed'] as const;
export function tabletErrorKey(error: unknown) {
  const value = error instanceof Error ? error.message : String(error ?? '');
  const reason = errors.find(name => value === name || value === 'client.tabletDisplay.' + name);
  return ('client.tabletDisplay.' + (reason ?? 'unsupported')) as `client.tabletDisplay.${typeof errors[number]}`;
}
