import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { Text, View } from 'react-native';
import { chatNotices } from '../../vendor/shared/remote-chat/taskStatus';
import { displayError, displayText, t, useLanguage } from '../i18n';
import type { ChatState } from './types';
import { palette, useStyles } from './styles';

export function ChatTaskStatus({ state, error = '' }: { state?: ChatState; error?: string }) {
  const css = useCss();
  const styles = useStyles();
  useLanguage();
  const { status, error: message } = chatNotices(state, error);
  const showStatus = status || state?.notificationError;
  if (!showStatus && !message) return null;
  return <>
    {showStatus && <View accessibilityLiveRegion="polite" style={css.content}>
      {status && <View style={css.row}>
        <Text style={css.label}>{displayText(status.label)}</Text>
        <Text style={css.detail}>{displayText(status.detail)}</Text>
      </View>}
      {state?.notificationError && <Text accessibilityRole="alert" style={css.detail}>
        {t('client.chatReliability.someAlertsCouldNotBeSavedCheckFreeSpaceOn')}</Text>}
    </View>}
    {!!message && <Text accessibilityRole="alert" accessibilityLiveRegion="polite"
      style={styles.conversationError}>{displayError(message)}</Text>}
  </>;
}

const useCss = createThemedStyles((color) => ({
  content: { paddingHorizontal: 16, paddingVertical: 6, gap: 4 },
  row: { gap: 2, maxWidth: 400 },
  label: { color: color(palette.ink, 'ink'), ...textMetrics(12, 18), fontWeight: '600' },
  detail: { color: color(palette.muted, 'muted'), ...textMetrics(12, 18), maxWidth: 400 },
}));
