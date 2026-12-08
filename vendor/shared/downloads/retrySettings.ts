export interface RetrySettings { maxRetries: number; intervalSeconds: number }
export const DEFAULT_RETRY_SETTINGS: Readonly<RetrySettings> = { maxRetries: 100, intervalSeconds: 1 };
const INT32_MAX = 2 ** 31 - 1;
export const MAX_RETRY_SECONDS = Math.floor(INT32_MAX / 1_000);
const KEY = 'remoteai:downloads:retry-settings';

export function validRetrySettings(value: unknown): value is RetrySettings {
  if (!value || typeof value !== 'object' || !('maxRetries' in value) || !('intervalSeconds' in value)) return false;
  const { maxRetries, intervalSeconds } = value;
  return typeof maxRetries === 'number' && Number.isInteger(maxRetries) && maxRetries >= 0 && maxRetries <= INT32_MAX
    && typeof intervalSeconds === 'number' && Number.isInteger(intervalSeconds)
    && intervalSeconds >= 1 && intervalSeconds <= MAX_RETRY_SECONDS;
}

export function parseRetryFields(attempts: string, seconds: string) {
  if (!/^\d+$/.test(attempts) || !/^\d+$/.test(seconds)) return null;
  const settings = { maxRetries: Number(attempts), intervalSeconds: Number(seconds) };
  return validRetrySettings(settings) ? settings : null;
}

export function retrySettingsStore(storage: {
  getItem(key: string): string | null; setItem(key: string, value: string): void;
}) {
  return {
    read(): RetrySettings {
      try {
        const value: unknown = JSON.parse(storage.getItem(KEY) ?? 'null');
        if (validRetrySettings(value)) return value;
      } catch { /* Use defaults if preferences are missing, invalid or inaccessible. */ }
      return DEFAULT_RETRY_SETTINGS;
    },
    save(value: RetrySettings) {
      if (!validRetrySettings(value)) throw new RangeError('Invalid download retry settings');
      storage.setItem(KEY, JSON.stringify(value));
    },
  };
}
