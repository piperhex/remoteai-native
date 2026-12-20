import type { AuthSession } from '../types';
import { deviceStatusWebSocketUrl } from '../realtime/deviceStatus';

/** Only permit a cleartext socket for a device-local development server. */
export function commandSocketUrl(baseUrl: string) {
  const url = new URL(deviceStatusWebSocketUrl(baseUrl));
  if (url.username || url.password) return;
  if (url.protocol !== 'wss:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return;
  return url.toString();
}

export function registration(session: AuthSession, deviceId: string, name: string, appVersion: string) {
  return JSON.stringify({
    type: 'authenticate', accessToken: session.accessToken, deviceId, name, appVersion,
    platform: 'android', capabilities: ['remote-command'],
  });
}
