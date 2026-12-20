import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';
import {
  canPair, checkAccess, connect, disconnect, dismissNotification, enableRoot,
  openDeveloperSettings, pair, preparePairing, useDeviceAccess,
} from './bridge';
import type { DevicePanel } from './panels';
import { parsePort } from './protocol';

type Step = 'start' | 'connect' | 'manual';
const errors = {
  BUSY: 'client.remoteCommand.busy', ROOT: 'client.wifiDebug.rootDenied', UNSUPPORTED: 'client.wifiDebug.unsupported',
  SETTINGS: 'client.wifiDebug.settingsError', PAIR: 'client.wifiDebug.pairFailed',
  CONNECT: 'client.wifiDebug.connectFailed', NO_PAIRING: 'client.wifiDebug.noPairing',
  NOTIFICATIONS: 'client.wifiDebug.noNotifications', ADB_ROOT: 'client.wifiDebug.adbRoot',
} as const;

type Failure = typeof errors[keyof typeof errors] | 'client.wifiDebug.interrupted';
function failure(code?: string | null): Failure | undefined {
  if (!code) return;
  return Object.hasOwn(errors, code) ? errors[code as keyof typeof errors] : 'client.wifiDebug.interrupted';
}

function connectionFailed(code?: string | null) {
  return code === 'CONNECT' || code === 'ADB_ROOT';
}

/** Keep the PIN local to this sheet. Clear it after every attempt, navigation or notification success. */
export function useDeviceSetup(panel: DevicePanel) {
  const status = useDeviceAccess();
  const { mode, paired, pairing, pairingError } = status;
  const root = panel === 'root';
  const connected = mode === (root ? 'root' : 'adb');
  const blocked = !connected && mode !== 'basic';
  const [step, setStep] = useState<Step>(paired ? 'connect' : 'start');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [pairPort, setPairPort] = useState('');
  const [code, setCode] = useState('');
  const [connectionPort, setConnectionPort] = useState('');
  const working = busy || pairing;
  const setup = !root && canPair && !connected && !blocked;
  const manual = step === 'manual';
  const number = manual ? pairPort : connectionPort;
  const validPort = parsePort(number, !manual);

  useEffect(() => () => { if (!root) dismissNotification(); }, [root]);
  useEffect(() => {
    if (connected) {
      setError(undefined);
      setCode('');
      dismissNotification();
    }
  }, [connected]);
  useEffect(() => {
    if (root || pairing) return;
    if ((paired && !pairingError) || connectionFailed(pairingError)) setStep('connect');
    if (pairingError) setError(pairingError);
  }, [root, paired, pairing, pairingError]);

  function navigate(next: Step) {
    Keyboard.dismiss();
    setStep(next);
    setCode('');
    setError(undefined);
    dismissNotification();
  }

  async function run(task: () => Promise<unknown>) {
    if (working) return;
    setBusy(true);
    setError(undefined);
    Keyboard.dismiss();
    try { await task(); }
    catch (e) {
      const reason = (e as { code?: string })?.code ?? 'FAILED';
      if (connectionFailed(reason)) setStep('connect');
      setError(reason);
    } finally {
      setCode('');
      await checkAccess().catch(() => undefined);
      setBusy(false);
    }
  }

  async function prepareSettings() {
    if (!await preparePairing().catch(() => false)) {
      navigate('manual');
      setError('NOTIFICATIONS');
      return;
    }
    await openDeveloperSettings();
  }

  return {
    ...status, root, connected, blocked, setup, step, working, busy, navigate, manual,
    back: setup && step !== 'start' && !working,
    message: failure(error), number, validPort, code, setCode, setPairPort, setConnectionPort,
    disconnect: () => run(disconnect),
    enableRoot: () => run(enableRoot),
    begin: () => run(prepareSettings),
    openSettings: () => run(openDeveloperSettings),
    pair: () => { if (validPort && code.length === 6) void run(() => pair(validPort, code)); },
    connect: () => { if (validPort !== null) void run(() => connect(validPort)); },
  };
}

export type DeviceSetup = ReturnType<typeof useDeviceSetup>;
