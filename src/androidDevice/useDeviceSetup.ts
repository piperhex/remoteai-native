import { useEffect, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import {
  canPair, checkAccess, confirmAdbRoot, connect, disconnect, dismissNotification, enableRoot, isWirelessDebugging,
  openSetupSettings, pair, preparePairing, useDeviceAccess,
} from './bridge';
import type { DevicePanel } from './panels';
import { parsePort } from './protocol';

type Step = 'start' | 'connect' | 'manual';
const errors = {
  BUSY: 'client.remoteCommand.busy', ROOT: 'client.wifiDebug.rootDenied', UNSUPPORTED: 'client.wifiDebug.unsupported',
  SETTINGS: 'client.wifiDebug.settingsError', PAIR: 'client.wifiDebug.pairFailed',
  CONNECT: 'client.wifiDebug.connectFailed', NO_PAIRING: 'client.wifiDebug.noPairing',
  NOTIFICATIONS: 'client.wifiDebug.noNotifications',
  PAIR_REQUIRED: 'client.wifiDebug.pairRequired',
} as const;

type Failure = typeof errors[keyof typeof errors] | 'client.wifiDebug.interrupted';
function failure(code?: string | null): Failure | undefined {
  if (!code) return;
  return Object.hasOwn(errors, code) ? errors[code as keyof typeof errors] : 'client.wifiDebug.interrupted';
}

/** Keep the PIN local to this sheet. Clear it after every attempt, navigation or notification success. */
export function useDeviceSetup(panel: DevicePanel) {
  const status = useDeviceAccess();
  const { mode, paired, pairing, pairingError, pairingStage } = status;
  const root = panel === 'root';
  const wireless = isWirelessDebugging(status);
  const connected = root ? mode === 'root' : wireless;
  const blocked = !connected && mode !== 'basic';
  const [route, setRoute] = useState<Step>();
  const step = route ?? (paired ? 'connect' : 'start');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [pairPort, setPairPort] = useState('');
  const [code, setCode] = useState('');
  const [connectionPort, setConnectionPort] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [customPort, setCustomPort] = useState(false);
  const running = useRef(false);
  const returnToGuide = useRef(false);
  const working = busy || pairing;
  const setup = !root && canPair && !connected && !blocked;
  const manual = step === 'manual';
  const number = manual ? pairPort : connectionPort;
  const validPort = parsePort(number, true);
  const searching = pairingStage === 'searching' || pairingStage === 'ready';
  const needsWireless = status.wirelessEnabled === false && !confirmed && !searching;

  function showError(reason: string) {
    if (reason === 'CONNECT') {
      setRoute('connect');
      setCustomPort(true);
    }
    if (reason === 'PAIR_REQUIRED') setRoute('start');
    setError(reason);
  }

  useEffect(() => () => { if (!root) dismissNotification(); }, [root]);
  useEffect(() => {
    if (connected) {
      setError(undefined);
      setCode('');
      setPairPort('');
      setConnectionPort('');
      setRoute(undefined);
      setCustomPort(false);
      setConfirmed(false);
      dismissNotification();
    }
  }, [connected]);
  useEffect(() => {
    if (!root && !pairing && pairingError) showError(pairingError);
  }, [root, pairing, pairingError]);
  useEffect(() => {
    if (!returnToGuide.current || !status.notificationsEnabled) return;
    returnToGuide.current = false;
    setRoute('start');
    setError(undefined);
    setPairPort('');
    setCode('');
  }, [status.notificationsEnabled]);

  function navigate(next: Step) {
    Keyboard.dismiss();
    returnToGuide.current = false;
    setRoute(next);
    setCode('');
    setPairPort('');
    setConnectionPort('');
    setCustomPort(false);
    setConfirmed(false);
    setError(undefined);
    dismissNotification();
    if (searching) void checkAccess().catch(() => undefined);
  }

  async function run(task: () => Promise<unknown>) {
    if (running.current || pairing) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    Keyboard.dismiss();
    try { await task(); }
    catch (e) {
      showError((e as { code?: string })?.code ?? 'FAILED');
    } finally {
      setCode('');
      await checkAccess().catch(() => undefined);
      running.current = false;
      setBusy(false);
    }
  }

  async function prepareSettings() {
    if (!await preparePairing().catch(() => false)) {
      navigate('manual');
      setError('NOTIFICATIONS');
      return;
    }
    try {
      await openSetupSettings('wireless');
    } catch (e) {
      dismissNotification();
      throw e;
    }
  }

  return {
    ...status, root, wireless, connected, blocked, setup, step, working, busy, navigate, manual,
    searching, needsWireless,
    customPort, showPort: () => setCustomPort(true), confirmWireless: () => setConfirmed(true),
    back: setup && step !== 'start' && !working,
    message: failure(error), number, validPort, code, setCode, setPairPort, setConnectionPort,
    disconnect: () => run(disconnect),
    confirmAdbRoot: (request: string) => run(() => confirmAdbRoot(request)),
    cancelAdbRoot: () => {
      setRoute('connect');
      setPairPort('');
      dismissNotification();
    },
    enableRoot: () => run(enableRoot),
    begin: () => run(prepareSettings),
    openSettings: () => run(() => openSetupSettings('wireless')),
    openWifi: () => run(() => openSetupSettings('wifi')),
    openNotifications: () => run(() => {
      returnToGuide.current = !root && !connected;
      if (root || mode === 'root') return openSetupSettings('rootNotifications');
      return openSetupSettings(connected ? 'adbNotifications' : 'notifications');
    }),
    stopSearch: () => navigate('start'),
    pair: () => { if (validPort !== null && code.length === 6) void run(() => pair(validPort, code)); },
    connect: () => { if (validPort !== null) void run(() => connect(validPort)); },
  };
}

export type DeviceSetup = ReturnType<typeof useDeviceSetup>;
