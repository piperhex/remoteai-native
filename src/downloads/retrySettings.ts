import Storage from 'expo-sqlite/kv-store';
import { retrySettingsStore, type RetrySettings } from '../../vendor/shared/downloads/retrySettings';
import type { DownloadNative } from './types';

export const deviceRetrySettings = retrySettingsStore({
  getItem: key => Storage.getItemSync(key),
  setItem: (key, value) => Storage.setItemSync(key, value),
});

export async function saveDeviceRetrySettings(value: RetrySettings, bridge?: DownloadNative) {
  const previous = deviceRetrySettings.read();
  deviceRetrySettings.save(value);
  try { await bridge?.setRetrySettings?.(value.maxRetries, value.intervalSeconds); }
  catch (error) { deviceRetrySettings.save(previous); throw error; }
}
