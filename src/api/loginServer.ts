import * as SecureStore from 'expo-secure-store';
import { normalizeLoginServer } from '../../vendor/shared/http/loginServer';
import { t } from '../i18n';
import { ApiError } from './responseError';

export const DEFAULT_CLOUD_BASE_URL = 'https://codex.onepiper.cloud';
const SERVER_KEY = 'codex-switch.mobile.login-server.v1';

export function loginServerUrl(value: string) {
  return normalizeLoginServer(value, key => new ApiError(t(key)));
}

export async function loadLoginServer() {
  try {
    const saved = await SecureStore.getItemAsync(SERVER_KEY);
    return saved ? loginServerUrl(saved) : DEFAULT_CLOUD_BASE_URL;
  } catch {
    return DEFAULT_CLOUD_BASE_URL;
  }
}

export async function saveLoginServer(value: string) {
  const server = loginServerUrl(value);
  if (server === DEFAULT_CLOUD_BASE_URL) await SecureStore.deleteItemAsync(SERVER_KEY);
  else await SecureStore.setItemAsync(SERVER_KEY, server);
  return server;
}
