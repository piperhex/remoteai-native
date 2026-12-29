import { useSyncExternalStore } from 'react';
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { t } from '../i18n';
import { successfulResult, type AndroidAccess, type DeviceApproval, type DeviceResult } from './protocol';

export interface AccessStatus {
  mode: AndroidAccess;
  port: number;
  adbRootRequest?: string | null;
  paired: boolean;
  pairing: boolean;
  pairingError?: string | null;
  wirelessEnabled?: boolean | null;
  wifiActive?: boolean | null;
  notificationsEnabled?: boolean;
  pairingStage?: 'searching' | 'ready' | 'pairing' | 'connecting' | null;
  commandBackground?: 'starting' | 'active' | 'locked' | 'notifications' | 'unavailable' | null;
}

/** The mode reports effective privileges. Only a Wi-Fi transport has a local port. */
export function isWirelessDebugging({ mode, port }: AccessStatus) {
  return mode === 'adb' || (mode === 'root' && port > 0);
}

/** Background access is local and expires with the currently authorized device session. */
export type ApprovalPolicy =
  | { readonly mode: Exclude<AndroidAccess, 'basic'>; readonly choice: 'ask' | 'session' }
  | { readonly mode: Exclude<AndroidAccess, 'basic'>; readonly choice: 'always' };

interface DeviceState extends AccessStatus {
  deviceId: string;
  online: boolean;
  secure: boolean;
  approval?: ApprovalPolicy;
}

type SetupDestination = 'wireless' | 'wifi' | 'notifications' | 'rootNotifications' | 'adbNotifications';

interface AndroidDeviceApi {
  status(): Promise<AccessStatus>;
  pair(port: number, code: string): Promise<AccessStatus>;
  connect(port: number): Promise<AccessStatus>;
  confirmAdbRoot(request: string): Promise<AccessStatus>;
  enableRoot(): Promise<AccessStatus>;
  setCommandBackground(mode: ApprovalPolicy['mode'] | null): void;
  configureCommandBackground(labels: Record<string, string>): void;
  disconnect(): Promise<AccessStatus>;
  prepareNotification(labels: Record<string, string>): Promise<boolean>;
  dismissNotification(): void;
  info(): Promise<string>;
  settings(destination: 'settings' | 'developer' | SetupDestination): Promise<void>;
  execute(id: string, request: DeviceApproval): Promise<DeviceResult>;
  cancel(id: string): void;
}

export const isAndroid = Platform.OS === 'android';
export const canPair = isAndroid && Number(Platform.Version) >= 30;
export const canUseRoot = isAndroid && Number(Platform.Version) >= 26;
const nativeApi = (): AndroidDeviceApi | undefined => isAndroid ? NativeModules.AndroidDevice : undefined;
const initial: AccessStatus = { mode: 'basic', port: 0, paired: false, pairing: false };
const listeners = new Set<() => void>();
let state: DeviceState = { ...initial, deviceId: '', online: false, secure: true };
let revision = 0;
let statusChange = 0;
let pending: Promise<AccessStatus> | undefined;

function update(patch: Partial<DeviceState>) {
  const next = { ...state, ...patch };
  if (!next.secure || !next.deviceId || next.mode === 'basic') {
    next.approval = undefined;
  } else if (next.approval?.mode !== next.mode || next.port !== state.port) {
    next.approval = next.online ? { mode: next.mode, choice: 'ask' } : undefined;
  } else if (!next.online && next.approval.choice !== 'always') {
    next.approval = undefined;
  }
  const background = next.approval?.choice === 'always' ? next.approval.mode : null;
  const previous = state.approval?.choice === 'always' ? state.approval.mode : null;
  if (background !== previous) {
    next.commandBackground = background ? 'starting' : null;
    requiredApi().setCommandBackground(background);
  }
  if (Object.keys(next).every(key => next[key as keyof typeof next] === state[key as keyof typeof next])) return;
  state = next;
  listeners.forEach(listener => listener());
}

export function setPresence(deviceId: string, online: boolean, secure = true) {
  // Rotate the object on every connection so old dialogs and in-flight requests lose their grant.
  const approval = deviceId === state.deviceId && state.approval?.choice === 'always'
    ? { ...state.approval } : undefined;
  update({ deviceId, online, secure, approval });
}

export function approvalPolicy() {
  return state.online ? state.approval : undefined;
}

export function commandBackgroundStatus() {
  return state.commandBackground;
}

// Connection eligibility must survive a network outage, while approvalPolicy stays offline until authentication.
export function canReceiveCommands(foreground: boolean) {
  const background = state.approval?.choice === 'always';
  if (state.commandBackground === 'locked') return background;
  return foreground || (background && state.commandBackground === 'active');
}

export function refreshCommandNotification() {
  if (state.approval?.choice !== 'always') return;
  const root = state.approval.mode === 'root';
  requiredApi().configureCommandBackground({
    title: t(root ? 'client.wifiDebug.rootCommandChannel' : 'client.wifiDebug.adbCommandChannel'),
    message: t('client.wifiDebug.rootCommandNotification'),
    stop: t(isWirelessDebugging(state) ? 'client.wifiDebug.disconnect' : 'client.wifiDebug.rootOff'),
  });
}

async function requestCommandNotifications() {
  refreshCommandNotification();
  if (Number(Platform.Version) < 33) return;
  const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  if (await PermissionsAndroid.check(permission) || state.approval?.choice !== 'always') return;
  await PermissionsAndroid.request(permission);
  refreshCommandNotification();
}

export function setApprovalChoice(expected: ApprovalPolicy, choice: ApprovalPolicy['choice']) {
  if (state.approval !== expected) return;
  if (expected.choice === choice) {
    if (choice === 'always' && state.commandBackground === 'unavailable') refreshCommandNotification();
    return;
  }
  if (!state.online && choice !== 'ask') return;
  if (choice === 'always') {
    update({ approval: { mode: expected.mode, choice } });
    void requestCommandNotifications().catch(() => {
      if (state.approval?.choice === 'always') update({ commandBackground: 'unavailable' });
    });
    return;
  }
  update({ approval: { mode: expected.mode, choice } });
}

export function subscribeDeviceAccess(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useDeviceAccess() {
  return useSyncExternalStore(subscribeDeviceAccess, () => state, () => state);
}

function requiredApi() {
  const api = nativeApi();
  if (!api) throw new Error('AndroidDevice');
  return api;
}

async function commit(action: (native: AndroidDeviceApi) => Promise<AccessStatus>) {
  const request = ++revision;
  pending = undefined;
  update({ approval: undefined });
  const next = await action(requiredApi());
  if (request === revision) {
    // A poll started while the permission dialog was open may still hold the old mode.
    revision++;
    pending = undefined;
    update(next);
  }
  return next;
}

// A native event can arrive while a poll is reading the old service or lock state.
export function checkAccess(changed = false): Promise<AccessStatus> {
  if (changed) statusChange++;
  if (pending) return pending;
  const version = revision;
  const check = Promise.resolve().then(async () => {
    try {
      for (;;) {
        const snapshot = statusChange;
        const status = await requiredApi().status();
        if (version !== revision) return checkAccess();
        if (snapshot !== statusChange) continue;
        update(status);
        return status;
      }
    } finally {
      if (pending === check) pending = undefined;
    }
  });
  pending = check;
  return check;
}

export const pair = (port: number, code: string) => commit(native => native.pair(port, code));
export const connect = (port: number) => commit(native => native.connect(port));
export const confirmAdbRoot = (request: string) => commit(native => native.confirmAdbRoot(request));
export const enableRoot = () => commit(native => native.enableRoot());
export const openSetupSettings = (target: SetupDestination) => requiredApi().settings(target);
export const cancelOperation = (id: string) => nativeApi()?.cancel(id);
export function dismissNotification() {
  nativeApi()?.dismissNotification();
  if (state.pairing) return;
  statusChange++;
  update({ pairingStage: null, pairingError: null, adbRootRequest: null });
}

export async function disconnect() {
  update({ mode: 'basic', port: 0, pairingError: null, pairingStage: null, adbRootRequest: null });
  await commit(native => native.disconnect());
}

export async function preparePairing() {
  if (Number(Platform.Version) >= 33 && !state.notificationsEnabled) {
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    const granted = await PermissionsAndroid.request(permission);
    if (granted !== PermissionsAndroid.RESULTS.GRANTED) return false;
  }
  return requiredApi().prepareNotification({
    title: t('client.wifiDebug.pairTitle'), searching: t('client.wifiDebug.searching'),
    ready: t('client.wifiDebug.replyHint'), stop: t('client.wifiDebug.stopSearch'),
    reply: t('client.wifiDebug.reply'), code: t('client.wifiDebug.code'), pending: t('client.wifiDebug.pending'),
    failed: t('client.wifiDebug.pairFailed'), missing: t('client.wifiDebug.noPairing'),
    invalid: t('client.wifiDebug.invalidCode'), expired: t('client.wifiDebug.codeTimeout'),
    retry: t('client.wifiDebug.retryPairing'), connecting: t('client.wifiDebug.searchConnection'),
    paired: t('client.wifiDebug.pairedOnly'), connected: t('client.wifiDebug.return'),
    root: t('client.wifiDebug.adbRootNotice'),
  });
}

export async function executeApproved(request: DeviceApproval) {
  const native = requiredApi();
  const started = Date.now();
  if (request.action === 'info') return successfulResult(await native.info(), Date.now() - started);
  if (request.action !== 'shell') {
    await native.settings(request.action);
    return successfulResult('OK', Date.now() - started);
  }
  return native.execute(request.id, request);
}
