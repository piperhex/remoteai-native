import type { IceServer } from '../remote-chat/protocol';
import { tabletOperations, type TabletOperations } from './tablet';
import { getInterfaceLanguage } from "../localization/interfaceLanguage";
import { translateMessage } from "../localization/messages";
import type { DesktopSecurity, DesktopSecurityChange } from './security';
import { withGuiToolWatch } from '../remote-chat/toolUpdates';

export const DESKTOP_OPERATION = 'remoteDesktop';
export const MAX_FPS = 144;
const MIN_RESOLUTION_DIMENSION = 320;
const MAX_RESOLUTION_DIMENSION = 8192;
export const DEFAULT_SETTINGS: DesktopSettings = { fps: 'auto', quality: 'auto' };
export type DesktopQuality = 'auto' | 'smooth' | 'clear' | 'original';
export type DesktopVideoCodec = 'h264' | 'h265';
export interface DesktopSettings {
  fps: 'auto' | number; quality: DesktopQuality; displayId?: string; clipboardChannel?: boolean;
  /** Session-only scaling below a compatibility ceiling for automatic quality. */
  adaptiveResolution?: boolean;
  retainedSession?: string;
  nativeMedia?: boolean; relayStandby?: boolean;
  videoCodecs?: DesktopVideoCodec[];
}
export interface DesktopDisplay { id: string; name: string; width: number; height: number; primary: boolean }
export interface DesktopPermissions {
  enabled: boolean; control: boolean; clipboardRead: boolean; clipboardWrite: boolean; files: boolean; audio: boolean;
}
export type DesktopPlatform = 'windows' | 'macos';
export type DesktopSystemPermission = 'screenRecording' | 'accessibility';
export interface DesktopPermissionStatus { required: DesktopSystemPermission | null }
export interface DesktopDisplays {
  security?: DesktopSecurity;
  displaySessions?: boolean;
  resolutions?: DesktopResolution[];
  privacyScreen?: boolean;
  displays?: DesktopDisplay[]; displayId?: string; permissions?: DesktopPermissions; platform?: DesktopPlatform;
}
export interface DesktopResolution { width: number; height: number }
export interface DesktopCapabilities {
  security?: boolean;
  inputFocus?: boolean;
  displaySessions?: boolean;
  clipboardNative?: boolean;
  clipboardFiles?: boolean;
  resolution?: boolean;
  privacyScreen?: boolean;
  platform?: DesktopPlatform;
  keyboard?: boolean; clipboard?: boolean; horizontalScroll?: boolean; control?: boolean;
}
/** Vertical bounds relative to the selected display; contains no text or application information. */
export interface DesktopInputFocus { top: number; bottom: number; lineHeight?: number }
export interface DesktopOffer extends DesktopDisplays {
  sdp: string; iceServers: IceServer[]; capabilities?: DesktopCapabilities; directUpgrade?: boolean;
  nativeMedia?: boolean; relayStandby?: boolean;
}
export interface DirectUpgrade { generation: number; action: 'start' | 'signal' | 'commit' | 'cancel' }
export interface DesktopSignal {
  answer?: string; candidates: RTCIceCandidateInit[]; directUpgrade?: DirectUpgrade; relayStandby?: DirectUpgrade;
}
export interface DesktopSignalReply {
  candidates: RTCIceCandidateInit[]; sdp?: string; generation?: number; committed?: boolean;
}
export type IceTarget = { directUpgrade?: { generation: number }; relayStandby?: { generation: number } };
export type WatchDesktopIce = (target: IceTarget, receive: (reply: DesktopSignalReply) => void,
  unavailable: () => void) => () => void;
export interface DesktopStats {
  videoCodec?: DesktopVideoCodec; captureMethod?: 'DXGI' | 'WGC' | 'GDI';
  hardwareEncoding?: boolean; hardwareDecoding?: boolean;
  nativeMedia?: boolean;
  audio?: 'starting' | 'playing' | 'unavailable';
  fps: number; width: number; height: number; bitrate: number; connection?: 'direct' | 'relay';
  receivedFps?: number; receivedBitrate?: number; elapsedSeconds?: number;
  decodedFrames?: number;
  videoReceiver?: import('./videoCounters').VideoCounters;
  videoSender?: {
    packets: number; repairs: number; repairRequests: number; peakWriteMs: number; peakFrameMs: number;
    rttMs?: number | null;
    sample?: number; durationMs?: number; sentBps?: number; minTargetBps?: number | null;
    lossBasisPoints?: number | null; capacityBps?: number | null; ackLagMs?: number | null; pendingBytes?: number | null;
  };
  rttMs?: number; decodeMs?: number; lossPercent?: number;
  transport?: 'UDP' | 'TCP' | 'TLS'; network?: 'Wi-Fi' | 'Ethernet' | 'Cellular';
}
export type DesktopInput =
  | { kind: 'move'; x: number; y: number }
  | { kind: 'button'; button: 'left' | 'right' | 'middle'; down: boolean }
  | { kind: 'wheel'; delta: number; horizontal?: boolean }
  | { kind: 'text'; text: string }
  | { kind: 'keyboard'; code: string; down: boolean }
  | { kind: 'key'; key: 'enter' | 'backspace' | 'escape' | 'tab' | 'desktop' | 'windows' };
export interface DesktopClient {
  tablet?: TabletOperations;
  watchIce?(id: string, ...args: Parameters<WatchDesktopIce>): () => void;
  watchInputFocus?(id: string, receive: (focus: DesktopInputFocus | null) => void, unavailable: () => void): () => void;
  watchSecurity?(id: string, receive: (state: DesktopSecurity) => void, unavailable: () => void): () => void;
  security?(id: string, change: DesktopSecurityChange): Promise<DesktopSecurity>;
  inputFocus?(id: string): Promise<DesktopInputFocus | null>;
  permissionStatus?(): Promise<DesktopPermissionStatus>;
  nativeMedia?: import('./nativeMedia').NativeMediaFactory;
  diagnostic?: import('../remote-chat/diagnostics').ConnectionDiagnostic;
  open(id: string, settings: DesktopSettings, takeover?: string): Promise<DesktopOffer>;
  signal(id: string, signal: DesktopSignal): Promise<DesktopSignalReply>;
  settings(id: string, settings: DesktopSettings): Promise<void>;
  privacy?(id: string, enabled: boolean): Promise<DesktopDisplays>;
  resolution?(id: string, resolution: DesktopResolution): Promise<DesktopDisplays>;
  close(id: string): Promise<void>;
}

export function desktopClient(request: <T>(body: object) => Promise<T>,
  diagnostic?: import('../remote-chat/diagnostics').ConnectionDiagnostic,
  nativeMedia?: import('./nativeMedia').NativeMediaFactory,
  watch?: import('../remote-chat/toolUpdates').WatchGuiTool): DesktopClient {
  const call = <T>(action: string, body: object) => request<T>({ operation: DESKTOP_OPERATION, action, ...body });
  return {
    diagnostic,
    nativeMedia,
    tablet: tabletOperations(request => call('tabletV1', { request })),
    watchIce: watch && ((id, target, receive, unavailable) =>
      watch({ operation: DESKTOP_OPERATION, action: 'iceCandidates', id, ...target }, receive, unavailable)),
    watchSecurity: watch && ((id, receive, unavailable) =>
      watch({ operation: DESKTOP_OPERATION, action: 'security', id, change: {} }, receive, unavailable)),
    watchInputFocus: watch && ((id, receive, unavailable) =>
      watch({ operation: DESKTOP_OPERATION, action: 'inputFocus', id }, receive, unavailable)),
    security: (id, change) => call('security', { id, change }),
    inputFocus: id => call('inputFocus', { id }),
    permissionStatus: withGuiToolWatch(() => call<DesktopPermissionStatus>('permissions', {}), watch),
    open: (id, settings, takeover) => call('open', {
      id, settings, takeoverSupported: true, ...(takeover ? { takeover } : {}),
    }),
    signal: (id, signal) => call('signal', { id, ...signal }),
    settings: (id, settings) => call('settings', { id, settings }),
    privacy: (id, enabled) => call('privacy', { id, enabled }),
    resolution: (id, resolution) => call('resolution', { id, resolution }),
    close: id => call('close', { id }),
  };
}

export function validateResolution(value: unknown): DesktopResolution {
  const size = value as Partial<DesktopResolution> | null;
  if (!size || !Number.isInteger(size.width) || !Number.isInteger(size.height)
    || size.width! < MIN_RESOLUTION_DIMENSION || size.height! < MIN_RESOLUTION_DIMENSION
    || size.width! > MAX_RESOLUTION_DIMENSION || size.height! > MAX_RESOLUTION_DIMENSION) {
    throw new Error('请选择有效的分辨率。');
  }
  return { width: size.width!, height: size.height! };
}

export function validateSettings(value: unknown): DesktopSettings {
  const input = value as Partial<DesktopSettings> | null;
  if (!input || !['auto', 'smooth', 'clear', 'original'].includes(String(input.quality))) {
    throw new Error('请选择有效的画质。');
  }
  if (input.fps !== 'auto' && (!Number.isInteger(input.fps) || Number(input.fps) < 1 || Number(input.fps) > MAX_FPS)) {
    throw new Error(translateMessage(getInterfaceLanguage(), "client.runtimeErrors.frameRateMustBeAWholeNumberFrom1To", { value1: MAX_FPS }));
  }
  if (input.displayId !== undefined && (typeof input.displayId !== 'string'
    || !input.displayId.length || input.displayId.length > 128)) {
    throw new Error('请选择有效的显示器。');
  }
  if (input.retainedSession !== undefined && (typeof input.retainedSession !== 'string'
    || !/^[a-zA-Z0-9-]{1,100}$/.test(input.retainedSession))) {
    throw new Error('桌面连接信息无效，请重新连接。');
  }
  if (input.videoCodecs !== undefined && (!Array.isArray(input.videoCodecs) || input.videoCodecs.length > 2
    || input.videoCodecs.some(codec => codec !== 'h264' && codec !== 'h265')
    || !input.videoCodecs.includes('h264'))) throw new Error('桌面连接信息无效，请重新连接。');
  return { fps: input.fps!, quality: input.quality!,
    ...(input.quality === 'clear' && input.adaptiveResolution === true ? { adaptiveResolution: true } : {}),
    ...(input.retainedSession === undefined ? {} : { retainedSession: input.retainedSession }),
    ...(input.videoCodecs ? { videoCodecs: [...new Set(input.videoCodecs)] } : {}),
    ...(input.nativeMedia === true ? { nativeMedia: true } : {}),
    ...(input.relayStandby === true ? { relayStandby: true } : {}),
    ...(input.clipboardChannel === true ? { clipboardChannel: true } : {}),
    ...(input.displayId === undefined ? {} : { displayId: input.displayId }) };
}
