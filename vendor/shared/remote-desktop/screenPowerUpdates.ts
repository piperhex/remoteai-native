import { ClientUpdatesConnection } from '../realtime/clientUpdates';
import { parseScreenPower, type ScreenPowerReading } from './screenControl';

type Receive = (reading: ScreenPowerReading) => void;
type Subscribe = (deviceId: string, receive: Receive, fallback: () => void) => () => void;
let current: Subscribe | undefined;
const listeners = new Set<() => void>();

/** The host holds credentials. Desktop can supply a native IPC subscription instead. */
export function registerScreenPowerUpdates(subscribe: Subscribe) {
  current = subscribe;
  listeners.forEach(update => update());
  return () => {
    if (current !== subscribe) return;
    current = undefined;
    listeners.forEach(update => update());
  };
}

export function subscribeScreenPower(deviceId: string, receive: Receive, fallback: () => void) {
  let stop: (() => void) | undefined;
  const update = () => {
    stop?.();
    stop = current?.(deviceId, receive, fallback);
    if (!stop) fallback();
  };
  listeners.add(update);
  update();
  return () => { listeners.delete(update); stop?.(); };
}

export function registerCloudScreenPower(options: {
  baseUrl: string;
  accessToken: () => string | undefined;
  recoverAuthentication: (token?: string) => Promise<void>;
}) {
  return registerScreenPowerUpdates((deviceId, receive, fallback) => {
    const connection = new ClientUpdatesConnection({
      baseUrl: options.baseUrl,
      topics: ['screen-power'],
      credentials: () => {
        const accessToken = options.accessToken();
        return accessToken ? { accessToken, deviceId } : undefined;
      },
      recoverAuthentication: options.recoverAuthentication,
      fallback,
      snapshot: (_, data) => {
        if (!options.accessToken()) return;
        try { receive(parseScreenPower(data)); } catch { receive('client.deviceScreen.failed'); }
      },
      error: (_, code) => {
        if (code === 'unknown_topic') fallback();
        else receive(code === 'device_offline' ? 'client.deviceScreen.openComputerApp' : 'client.deviceScreen.failed');
      },
    });
    connection.start();
    return () => connection.stop();
  });
}
