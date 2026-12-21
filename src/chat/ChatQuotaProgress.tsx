import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import type { usageTrailing, UsageSummary } from '../../vendor/shared/remote-chat/usage';
import { settingsQuotaAmounts } from '../../vendor/shared/remote-chat/settingsPresentation';
import { remainingStroke } from '../../vendor/shared/quota';
import { createThemedStyles } from '../theme/styles';
import { useThemeColor } from '../theme/store';
import { textMetrics } from '../theme/text';
import { t } from '../i18n';

export function ChatQuotaProgress({ trailing, remaining, estimate }: {
  trailing: NonNullable<ReturnType<typeof usageTrailing>>; remaining: number;
  estimate?: UsageSummary['estimatedQuota'];
}) {
  const styles = useStyles();
  const color = useThemeColor();
  const [showHelp, setShowHelp] = useState(false);
  const { quota } = trailing;
  if (!quota) return <Text style={styles.api} accessibilityLabel={trailing.description}>{trailing.text}</Text>;
  const text = `${trailing.text} · ${quota.remaining} · ${quota.total}`;
  const percent = Math.min(100, Math.max(0, remaining));
  return <View style={styles.container}>
    <View style={styles.header}>
      <Text style={styles.label}>{t('client.chatSettings.quotaRemaining')}{'  '}
        <Text style={styles.percent}>{trailing.text}</Text></Text>
      <View style={styles.details}>
        <Text style={styles.amount}>{settingsQuotaAmounts(estimate)}</Text>
        <Pressable style={styles.helpButton} hitSlop={8} accessibilityRole="button"
          accessibilityLabel={t('client.chatQuota.estimateHelp')} accessibilityState={{ expanded: showHelp }}
          onPress={() => setShowHelp(value => !value)}>
          <Feather name="help-circle" size={16} color={color('#596772', 'muted')} />
        </Pressable>
      </View>
    </View>
    <View style={styles.track} pointerEvents="none" accessible accessibilityRole="progressbar"
      accessibilityLabel={trailing.description} accessibilityHint={quota.description}
      accessibilityValue={{ min: 0, max: 100, now: percent, text }}>
      <View style={[styles.fill, { width: `${percent}%`, backgroundColor: remainingStroke(Math.round(remaining)) }]} />
    </View>
    {showHelp && <Text style={styles.help} accessibilityLiveRegion="polite">
      {t('client.chatQuota.estimateAccuracy')}
    </Text>}
  </View>;
}

const useStyles = createThemedStyles(color => ({
  container: { gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: color('#dfe8e7', 'border') },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  label: { ...textMetrics(13, 20), color: color('#596772', 'muted') },
  details: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexGrow: 1, flexShrink: 1 },
  amount: { ...textMetrics(13, 20), color: color('#17211b', 'ink'), flexShrink: 1, textAlign: 'right' },
  helpButton: { width: 24, minHeight: 26, alignSelf: 'flex-end', alignItems: 'center', justifyContent: 'center' },
  help: { ...textMetrics(13, 20), color: color('#596772', 'muted'), maxWidth: 400 },
  track: { height: 13, borderRadius: 7, overflow: 'hidden', backgroundColor: color('#dfe8e7', 'elevated') },
  fill: { height: '100%', borderRadius: 7 },
  percent: { fontWeight: '600', color: color('#17211b', 'ink') },
  api: { ...textMetrics(12, 20), color: color('#b45d00', 'warning'), fontWeight: '600' },
}));
