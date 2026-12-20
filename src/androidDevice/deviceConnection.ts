import { randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';
import { DeviceStatusConnection } from '../../vendor/shared/realtime/deviceStatusConnection';
import { expo } from '../../app.json';
import { refreshSession } from '../api/adminSession';
import { isCurrentSession, onSessionChange } from '../api/sessionStore';
import { t } from '../i18n';
import type { AuthSession } from '../types';
import { approvalPolicy, cancelOperation, checkAccess, disconnect, executeApproved, setPresence } from './bridge';
import { parseMessage, type DeviceApproval } from './protocol';
import { commandSocketUrl, registration } from './registration';
import { AndroidRequestHost, type RequestHandler } from './requestHost';

const ID_KEY = 'remoteai.device.android.v1';

async function installationId() {
  const saved = await SecureStore.getItemAsync(ID_KEY);
  if (saved) return saved;
  const id = randomUUID();
  await SecureStore.setItemAsync(ID_KEY, id);
  return id;
}

type Prompts = Pick<RequestHandler, 'confirm' | 'needsDebugging'>;

/** Keep the registration and all pending decisions scoped to one foreground sign-in. */
export function registerDevice(session: AuthSession, prompts: Prompts) {
  let active = true;
  let connection: DeviceStatusConnection | undefined;
  let host: AndroidRequestHost | undefined;
  let foreground = AppState.currentState === 'active';
  const current = () => active && isCurrentSession(session);
  const refresh = () => { void checkAccess().catch(() => undefined); };
  const subscription = AppState.addEventListener('change', state => {
    foreground = state === 'active';
    if (foreground) refresh();
    connection?.setForeground(foreground);
  });
  const unsubscribe = onSessionChange(() => { if (!isCurrentSession(session)) stop(); });

  function stop() {
    if (!active) return;
    active = false;
    unsubscribe();
    subscription.remove();
    connection?.stop();
    setPresence('', false);
    void disconnect().catch(() => undefined);
  }

  async function start() {
    const url = commandSocketUrl(session.baseUrl);
    if (!url) return setPresence('', false, false);
    const id = await installationId();
    if (!current()) return;
    const name = Platform.OS === 'android' ? Platform.constants.Model || 'Android' : 'Android';
    setPresence(id, false);
    let token: string;
    connection = new DeviceStatusConnection({
      url,
      subscribe: () => {
        token = session.accessToken;
        return registration(session, id, name, expo.version);
      },
      recoverAuthentication: async () => {
        if (current() && token === session.accessToken) await refreshSession(session);
      },
      message: raw => {
        if (!current() || !foreground) return false;
        if (host) { host.receive(raw); return false; }
        const message = parseMessage(raw);
        if (message?.type !== 'authenticated' || message.deviceId !== id) return false;
        host = new AndroidRequestHost({
          ...prompts,
          approvalPolicy,
          mode: async () => (await checkAccess()).mode,
          execute: executeApproved,
          cancel: cancelOperation,
          send: data => connection?.send(data),
          error: key => key === 'busy' ? t('client.remoteCommand.busy') : t(`client.wifiDebug.${key}`),
        });
        setPresence(id, true);
        return true;
      },
      disconnected: () => {
        host?.stop();
        host = undefined;
        if (active) setPresence(id, false);
      },
    });
    connection.setForeground(foreground);
    connection.start();
  }
  refresh();
  void start().catch(() => { if (current()) setPresence('', false); });
  return { stop, decide: (request: DeviceApproval, allow: boolean) => host?.decide(request, allow) };
}
