import { Pressable, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useWebhookNotice } from '../../vendor/shared/webhooks/useWebhookNotice';
import { t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import type { WebhookSession } from './session';

export function WebhookNotice({ inbox, open }: { inbox: WebhookSession; open: () => void }) {
  const visible = useWebhookNotice(inbox.subscribe);
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  useLanguage();
  if (!visible) return null;
  return <Pressable accessibilityRole="button" accessibilityLiveRegion="polite"
    accessibilityLabel={t('client.webhooks.openInbox')} onPress={open}
    style={[styles.notice, { top: insets.top + 8 }]}>
    <Text style={styles.message}>{t('client.webhooks.received')}</Text>
    <Text style={styles.action}>{t('client.webhooks.openInbox')}</Text>
  </Pressable>;
}

const useStyles = createThemedStyles(color => ({
  notice: {
    position: 'absolute', zIndex: 10, alignSelf: 'center', alignItems: 'center', justifyContent: 'space-between',
    flexDirection: 'row', gap: 12, paddingVertical: 10, paddingHorizontal: 16, maxWidth: 400, width: '94%',
    borderRadius: 12, backgroundColor: color('#fff', 'surface'), borderColor: color('#dde5e2', 'border'),
    borderWidth: 1, boxShadow: '0 4px 16px #1a24321a', minHeight: 48,
  },
  message: { ...textMetrics(14, 22), color: color('#181818', 'ink'), flexShrink: 1 },
  action: { ...textMetrics(14, 22), fontWeight: '600', color: color('#078762', 'accent'), flexShrink: 1 },
}));
