import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { idleDownload } from '../../vendor/shared/app-update/idleDownload';
import { canAutoDownload } from './androidSharedDownload';
import { type AppRelease, refreshAndroidUpdateDownloadState, startAndroidUpdateDownload } from './appUpdate';
import { onCheckedRelease, startupUpdateOptions } from './startupUpdate';

/** Only prepare an APK after an idle minute on Wi-Fi; installation always needs the user's action. */
export function useIdleAppUpdate() {
  const scheduler = useRef<ReturnType<typeof idleDownload> | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let pending: AppRelease | null = null;
    const current = idleDownload({
      eligible: async () => !!pending?.androidAsset && AppState.currentState === 'active' && await canAutoDownload(),
      run: async active => {
        const release = pending;
        if (!release?.androidAsset) return;
        const state = await refreshAndroidUpdateDownloadState();
        if (!active() || state.status === 'downloading' || state.status === 'downloaded') return;
        if (state.status === 'cancelled' && state.version === release.version) return;
        const ignored = await startupUpdateOptions.readIgnoredVersion();
        const wifi = await canAutoDownload();
        if (!wifi || !active() || AppState.currentState !== 'active') return;
        pending = null;
        if (release.version !== ignored) await startAndroidUpdateDownload(release, { wifiOnly: true });
      },
    });
    const unsubscribe = onCheckedRelease(release => { pending = release; current.touch(); });
    scheduler.current = current;
    const listener = AppState.addEventListener('change', () => current.touch());
    return () => { unsubscribe(); current.dispose(); listener.remove(); scheduler.current = null; };
  }, []);
  return () => scheduler.current?.touch();
}
