import { retrySettingsStore } from './retrySettings';

export const browserRetrySettings = retrySettingsStore({
  getItem: key => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
});
