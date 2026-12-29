import { useCallback, useEffect, useState } from 'react';
import { AppState, DeviceEventEmitter } from 'react-native';
import { accountRouteRevision } from '../../vendor/shared/accounts/antigravityAccounts';
import { useAccountConnection } from '../../vendor/shared/accounts/useAccountConnection';
import { useAntigravityAccounts } from '../../vendor/shared/accounts/useAntigravityAccounts';
import type { ConnectionEvents } from '../../vendor/shared/remote-chat/client/connection';
import { CHAT_SERVICE_STOPPED } from '../chat/backgroundConnection';
import { MobileChatConnection } from '../chat/connection';
import type { AuthSession, RemoteDevice } from '../types';

/** Account credentials and the external proxy both belong to the selected computer. */
export function useDeviceAntigravity(session: AuthSession, devices: RemoteDevice[], active: boolean) {
  const [deviceId, chooseDevice] = useState('');
  const online = devices.filter(item => item.online);
  const device = online.find(item => item.deviceId === deviceId) ?? online[0];
  const target = active && device ? device.deviceId : '';
  const create = useCallback((events: ConnectionEvents) =>
    new MobileChatConnection({ session, deviceId: target, ...events }), [session, target]);
  const { controller, ready, revision } = useAccountConnection(create, Boolean(target));
  useEffect(() => {
    if (!target) return;
    const stopped = DeviceEventEmitter.addListener(CHAT_SERVICE_STOPPED, controller.stop);
    const resumed = AppState.addEventListener('change', next => { if (next === 'active') controller.start(); });
    return () => { stopped.remove(); resumed.remove(); };
  }, [controller, target]);
  const route = accountRouteRevision(device, revision);
  const management = useAntigravityAccounts(controller.antigravityAccounts, ready, route);
  return { management, online, device, chooseDevice };
}
