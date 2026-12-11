import { screenPowerPath, type ReadScreenPower, type ScreenPowerRequest } from './screenControl';

export type DeviceAction = 'screenOn' | 'screenOff' | 'revoke' | 'remove';

export interface DesktopDeviceActions {
  read: ReadScreenPower;
  run: (deviceId: string, action: DeviceAction, signal: AbortSignal) => Promise<unknown>;
}

export function sendDeviceAction(
  request: ScreenPowerRequest, deviceId: string, action: DeviceAction, signal: AbortSignal,
) {
  if (action === 'screenOff' || action === 'screenOn') {
    return request(screenPowerPath(deviceId), {
      method: 'POST', signal, body: JSON.stringify({ action: action === 'screenOff' ? 'off' : 'on' }),
    });
  }
  const path = `/devices/${encodeURIComponent(deviceId)}${action === 'revoke' ? '/service-credential' : ''}`;
  return request(path, { method: 'DELETE', signal });
}
