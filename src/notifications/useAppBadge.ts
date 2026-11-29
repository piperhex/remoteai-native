import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useLanguage } from '../i18n';
import { updateAppBadge } from './appBadge';

export function useAppBadge(count: number | undefined) {
  const language = useLanguage();
  useEffect(() => {
    if (count === undefined) return;
    void updateAppBadge(count);
    const subscription = AppState.addEventListener('change', () => {
      // Refresh after permission/settings changes and before leaving for the launcher.
      void updateAppBadge(count);
    });
    return () => subscription.remove();
  }, [count, language]);
}
