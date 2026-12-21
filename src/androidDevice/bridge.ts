import { useSyncExternalStore } from 'react';
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { t } from '../i18n';
import { successfulResult, type AndroidAccess, type DeviceApproval, type DeviceResult } from './protocol';

export interface AccessStatus {
  mode: AndroidAccess;
  port: number;
  paired: boolean;
  pairing: boolean;
  pairingError?: string | null;
  wirelessEnabled?: boolean | null;
  wifiActive?: boolean | null;
  notificationsEnabled?: boolean;
  pairingStage?: 'searching' | 'ready' | 'pairing' | 'connecting' | null;
}

/** Each foreground connection and access mode gets a new, local-only choice. */
export interface ApprovalPolicy {
  readonly mode: Exclude<AndroidAccess, 'basic'>;
  readonly allowAll: boolean;
}

interface DeviceState extends AccessStatus {
  deviceId: string;
  online: boolean;
  secure: boolean;
  approval?: ApprovalPolicy;
}

interface AndroidDeviceApi {
  status(): Promise<AccessStatus>;
  pair(port: number, code: string): Promise<AccessStatus>;
  connect(port: number): Promise<AccessStatus>;
  enableRoot(): Promise<AccessStatus>;
  disconnect(): Promise<AccessStatus>;
  prepareNotification(labels: Record<string, string>): Promise<boolean>;
  dismissNotification(): void;
  info(): Promise<string>;
  settings(destination: 'settings' | 'wifi' | 'developer' | 'wireless' | 'notifications'): Promise<void>;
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
let pending: Promise<AccessStatus> | undefined;

function update(patch: Partial<DeviceState>) {
  const next = { ...state, ...patch };
  if (!next.online || !next.secure || next.mode === 'basic') {
    next.approval = undefined;
  } else if (next.approval?.mode !== next.mode || next.port !== state.port) {
    next.approval = { mode: next.mode, allowAll: false };
  }
  if (Object.keys(next).every(key => next[key as keyof typeof next] === state[key as keyof typeof next])) return;
  state = next;
  listeners.forEach(listener => listener());
}

export function setPresence(deviceId: string, online: boolean, secure = true) {
  // A fresh authentication never inherits consent, even on the same phone and account.
  update({ deviceId, online, secure, approval: undefined });
}

export function approvalPolicy() {
  return state.approval;
}

export function setAllowAll(expected: ApprovalPolicy, allowAll: boolean) {
  if (state.approval !== expected || expected.allowAll === allowAll) return;
  update({ approval: { mode: expected.mode, allowAll } });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useDeviceAccess() {
  return useSyncExternalStore(subscribe, () => state, () => state);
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

export function checkAccess(): Promise<AccessStatus> {
  if (pending) return pending;
  const version = revision;
  const check = Promise.resolve().then(() => requiredApi().status()).then(status => {
    if (version !== revision) return checkAccess();
    update(status);
    return status;
  }).finally(() => { if (pending === check) pending = undefined; });
  pending = check;
  return check;
}

export const pair = (port: number, code: string) => commit(native => native.pair(port, code));
export const connect = (port: number) => commit(native => native.connect(port));
export const enableRoot = () => commit(native => native.enableRoot());
export const openSetupSettings = (target: 'wireless' | 'wifi' | 'notifications') => requiredApi().settings(target);
export const cancelOperation = (id: string) => nativeApi()?.cancel(id);
export function dismissNotification() {
  nativeApi()?.dismissNotification();
  if (!state.pairing) update({ pairingStage: null, pairingError: null });
}

export async function disconnect() {
  update({ mode: 'basic', port: 0, pairingError: null, pairingStage: null });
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
    root: t('client.wifiDebug.adbRoot'),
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
  try {
    return await native.execute(request.id, request);
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'ROOT' || code === 'ADB_ROOT') await disconnect();
    throw error;
  }
}
