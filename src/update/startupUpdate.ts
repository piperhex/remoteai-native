import * as SecureStore from 'expo-secure-store';
import type { StartupUpdateOptions } from '../../vendor/shared/app-update/useStartupUpdate';
import { checkForAppUpdate, getAndroidUpdateDownloadState,
  refreshAndroidUpdateDownloadState, type AppRelease } from './appUpdate';

const IGNORED_VERSION_KEY = 'codex-switch.mobile.ignored-update-version.v1';
const listeners = new Set<(release: AppRelease | null) => void>();

/** The launch check and release-change subscription already resolve the package metadata. */
export function onCheckedRelease(listener: (release: AppRelease | null) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const startupUpdateOptions: StartupUpdateOptions<AppRelease> = {
  releaseTopic: 'native',
  async check() {
    const [result] = await Promise.all([
      checkForAppUpdate(),
      refreshAndroidUpdateDownloadState(),
    ]);
    const download = getAndroidUpdateDownloadState();
    // Existing downloads already have their own progress and installation prompt.
    const available = result.updateAvailable && download.status !== 'downloading' && download.status !== 'downloaded'
      ? result.release : null;
    listeners.forEach(listener => listener(available));
    return available;
  },
  readIgnoredVersion: () => SecureStore.getItemAsync(IGNORED_VERSION_KEY),
  writeIgnoredVersion: (version) => SecureStore.setItemAsync(IGNORED_VERSION_KEY, version),
};
