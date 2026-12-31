import type { ThemeColor } from '../../vendor/shared/theme/mode';
import { useThemeColor } from '../theme/store';
import { t, useLanguage } from '../i18n';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import type { AccountSummary, UsageWindow } from '../types';
import { maskEmail, resetLabel } from './formatters';
import { accountColors as colors, useStyles } from './styles';

interface AccountCardProps {
  account: AccountSummary;
  privateMode: boolean;
  onOpenDetails: (account: AccountSummary) => void;
}

function planColors(plan: string, color: ThemeColor) {
  switch (plan.trim().toLowerCase()) {
    case 'plus': return { ink: color(colors.blue, 'info'), background: color(colors.paleBlue, 'infoSoft') };
    case 'free': return { ink: color(colors.orange, 'warning'), background: color(colors.paleOrange, 'warningSoft') };
    default: return { ink: color(colors.green, 'accent'), background: color(colors.mint, 'accentSoft') };
  }
}

const CRITICAL_QUOTA_PERCENT = 15;
const LOW_QUOTA_PERCENT = 40;
const PERCENT_COLUMN_WIDTH = 46;

function usageAppearance(remaining: number | null, plan: string, color: ThemeColor) {
  if (remaining === null) return { fill: 'transparent', textColor: color(colors.muted, 'muted') };
  if (remaining <= CRITICAL_QUOTA_PERCENT) {
    return { fill: colors.danger, textColor: color(colors.danger, 'danger') };
  }
  if (remaining <= LOW_QUOTA_PERCENT) {
    return { fill: colors.warning, textColor: color(colors.warning, 'warning') };
  }
  return plan.trim().toLowerCase() === 'plus'
    ? { fill: '#48b7ff', textColor: color(colors.blue, 'info') }
    : { fill: '#56d2ae', textColor: color(colors.green, 'accent') };
}

function AccountUsage({ usage, plan }: { usage?: UsageWindow | null; plan: string }) {
  const styles = useStyles();
  const color = useThemeColor();
  const { fontScale } = useWindowDimensions();
  useLanguage();
  const remaining = usage && Number.isFinite(usage.remainingPercent)
    ? Math.max(0, Math.min(100, Math.round(usage.remainingPercent))) : null;
  const { fill, textColor } = usageAppearance(remaining, plan, color);
  return <View style={styles.usage}>
    <View style={styles.meter}>
      <View style={styles.track} accessibilityRole="progressbar"
        accessibilityLabel={t("client.accounts.remainingQuota")} accessibilityValue={remaining === null
          ? { text: t("client.accounts.usageUnavailable") } : { min: 0, max: 100, now: remaining }}>
        {remaining !== null && <View style={[styles.fill, { width: `${remaining}%`, backgroundColor: fill }]} />}
      </View>
      <Text style={[styles.remaining, { minWidth: PERCENT_COLUMN_WIDTH * fontScale, color: textColor }]}>
        {remaining === null ? '--' : `${remaining}%`}
      </Text>
    </View>
    <View style={styles.reset}>
      <Ionicons name="time-outline" size={15} color={color(colors.muted, 'muted')} />
      <Text style={styles.resetText}>{remaining === null ? t("client.accounts.usageUnavailable") : resetLabel(usage?.resetsAt)}</Text>
    </View>
  </View>;
}

export function AccountCard({ account, privateMode, onOpenDetails }: AccountCardProps) {
  const color = useThemeColor();
  const styles = useStyles();
  useLanguage();
  const email = privateMode ? maskEmail(account.email) : account.email;
  const plan = account.plan || 'ChatGPT';
  const accent = planColors(plan, color);
  return <Pressable accessibilityRole="button" accessibilityLabel={t("client.accounts.accountDetailsFor", { value1: email })}
    accessibilityHint={t("client.mobile.viewFullAccountDetails")} onPress={() => onOpenDetails(account)}
    style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
    <View style={styles.cardContent}>
      <View style={styles.identity}>
        <View style={[styles.badge, { backgroundColor: accent.background }]}>
          <Text style={[styles.plan, { color: accent.ink }]} numberOfLines={1}>{plan}</Text>
        </View>
        <Text style={styles.email} numberOfLines={1}>{email}</Text>
      </View>
      <AccountUsage usage={account.usage.primary} plan={plan} />
    </View>
  </Pressable>;
}
