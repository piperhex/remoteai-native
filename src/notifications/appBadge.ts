import { NativeModules, Platform } from 'react-native';
import { setBadgeCountAsync } from 'expo-notifications';
import { t } from '../i18n';

interface AppBadgeModule {
  setCount(count: number, label: string): Promise<boolean>;
}

const android: AppBadgeModule | undefined = NativeModules.AppBadge;
let operation = Promise.resolve();
let latestCount: number | undefined;

/** Serialize writes so an older OS request cannot overwrite a newer count or sign-out. */
export function updateAppBadge(count: number): Promise<void> {
  latestCount = count;
  const next = operation.then(async () => {
    if (Platform.OS === 'android') {
      // Expo's Android setBadgeCountAsync(0) cancels ALL notifications, including downloads.
      if (!android) return;
      await android.setCount(count, t('client.chat.unreadReply'));
    } else if (Platform.OS === 'ios') {
      await setBadgeCountAsync(count);
    }
  });
  operation = next.catch(() => { console.warn('Unable to update the application unread badge.'); });
  return operation;
}

export function refreshAppBadge(): Promise<void> {
  return latestCount === undefined ? Promise.resolve() : updateAppBadge(latestCount);
}
