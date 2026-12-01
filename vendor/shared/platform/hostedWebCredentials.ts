const STORAGE_KEY = 'codex-switch:hosted-web-api-key';
let memoryApiKey: string | undefined;

/** Credentials belong to the serving origin, including its port, across browser tabs. */
export function readHostedWebApiKey(): string {
  if (memoryApiKey !== undefined) return memoryApiKey;
  try {
    return window.localStorage.getItem(STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function writeHostedWebApiKey(value: string) {
  memoryApiKey = value;
  try {
    if (value) window.localStorage.setItem(STORAGE_KEY, value);
    else window.localStorage.removeItem(STORAGE_KEY);
    memoryApiKey = undefined;
  } catch {
    // Retain the in-memory fallback when browser storage is unavailable.
  }
}

/** A delayed rejection must not remove a replacement saved by another tab. */
export function clearRejectedHostedWebApiKey(rejectedKey: string) {
  if (readHostedWebApiKey() === rejectedKey) writeHostedWebApiKey('');
}
