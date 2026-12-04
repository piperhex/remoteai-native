import { createThemedStyles } from '../theme/styles';
import { useThemeColor } from '../theme/store';
import { useRetrySeconds } from '../../vendor/shared/conversation/useRetrySeconds';
import { Pressable, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTurnRetry } from '../../vendor/shared/chat/TurnRetryContext';
import { t } from '../i18n';
import { palette } from './styles';
import { textMetrics } from '../theme/text';

export function ChatRetryButton({ turnId, variant = 'inline', retryAtMs }: {
  turnId: string; variant?: 'inline' | 'capacity'; retryAtMs?: number;
}) {
  const styles = useStyles();
  const color = useThemeColor();
  const action = useTurnRetry(turnId);
  const capacity = variant === 'capacity';
  const seconds = useRetrySeconds(retryAtMs);
  const expired = !!retryAtMs && !seconds;
  if (!action) return null;
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: action.disabled || expired }}
    disabled={action.disabled || expired} hitSlop={{ top: 8, bottom: 8 }} onPress={() => { void action.retry(); }}
    style={[styles.button, capacity && styles.capacityButton, action.disabled && styles.disabled]}>
    <Ionicons name="refresh-outline" size={14}
      color={capacity ? color(palette.ink, 'ink') : color('#c96c3d', 'warning')} />
    <Text style={[styles.label, capacity && styles.capacityLabel]}>
      {action.pending || expired ? t("client.chat.retrying") : t("client.terminal.retry")}
      {!!retryAtMs && seconds > 0 && !action.pending && ` ${t("client.composer.retryingAutomaticallyInSeconds", { value1: seconds })}`}
    </Text>
  </Pressable>;
}

const useStyles = createThemedStyles((color) => ({
  button: { flexDirection: 'row', alignItems: 'center', gap: 2, padding: 2,
    borderWidth: 1, borderColor: color('#c96c3d', 'warning'), borderRadius: 4 },
  label: { color: color('#c96c3d', 'warning'), ...textMetrics(12, 16) },
  capacityButton: { paddingVertical: 4, paddingHorizontal: 9, borderColor: color(palette.ink, 'ink') },
  capacityLabel: { color: color(palette.ink, 'ink'), ...textMetrics(14, 20) },
  disabled: { opacity: 0.5 },
}));
