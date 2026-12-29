import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { antigravityExternalAction, antigravityPlan, type AntigravityAccount,
  type AntigravityQuota, type AntigravityUsage } from '../../vendor/shared/accounts/antigravityAccounts';
import { creditDisplay, quotaDisplay } from '../../vendor/shared/accounts/antigravityQuota';
import type { AntigravityManagement } from '../../vendor/shared/accounts/useAntigravityAccounts';
import { accountSourceLabel } from '../../vendor/shared/accounts/source';
import { t, useLanguage } from '../i18n';
import { textMetrics } from '../theme/text';
import { createThemedStyles } from '../theme/styles';
import { accountColors as colors, useStyles } from './styles';
import { maskEmail } from './formatters';
import { AccountMenu } from './AntigravityAccountMenu';

function Quota({ quota }: { quota: AntigravityQuota }) {
  const s = useCard();
  const { label, resets, tone } = quotaDisplay(quota, useLanguage());
  const value = quota.remainingPercent;
  return <View style={s.quota}>
    <View style={s.line}>
      <Text style={s.heading}>{quota.name}</Text><Text style={s.body}>{label}</Text>
    </View>
    {value != null && <View style={s.track} accessibilityRole="progressbar" accessibilityLabel={quota.name}
      accessibilityValue={{ min: 0, max: 100, now: value }}>
      <View style={[s[tone], { height: '100%', width: `${value}%` }]} />
    </View>}
    {resets && <Text style={s.muted}>{resets}</Text>}
  </View>;
}

function Usage({ usage }: { usage?: AntigravityUsage }) {
  const [expanded, setExpanded] = useState(false);
  const s = useCard();
  return <>
    {(['5h', 'weekly'] as const).map(key => {
      const quotas = usage?.windows.filter(item => item.window === key);
      return <View key={key} style={s.section}>
        <Text style={s.heading}>{t(key === '5h'
          ? 'client.accounts.primaryUsageWindow' : 'client.accounts.secondaryUsageWindow')}</Text>
        {quotas?.length ? quotas.map(quota => <Quota key={quota.name} quota={quota} />) : <Text style={s.body}>—</Text>}
      </View>;
    })}
    {!!usage?.models.length && <View style={s.section}>
      <Pressable style={s.models} accessibilityRole="button" accessibilityState={{ expanded }}
        onPress={() => setExpanded(open => !open)}>
        <Feather name={expanded ? 'chevron-down' : 'chevron-right'} color={s.body.color} size={16} />
        <Text style={s.body}>{t('client.shared.model')}</Text>
      </Pressable>
      {expanded && usage.models.map(quota => <Quota key={quota.name} quota={quota} />)}
    </View>}
    {!!usage?.credits.length && <View style={s.section}>
      <Text style={s.heading}>{t('client.chat.accountCredits')}</Text>
      {creditDisplay(usage.credits).map(credit => <Text style={s.body} key={credit.kind}>{credit.label}</Text>)}
    </View>}
  </>;
}

export function AntigravityAccountCard({ account, manager, privateMode }: {
  account: AntigravityAccount; manager: AntigravityManagement; privateMode: boolean;
}) {
  useLanguage();
  const common = useStyles();
  const s = useCard();
  const email = privateMode ? maskEmail(account.email) : account.email;
  const action = antigravityExternalAction(account);
  const disabled = !manager.ready || manager.busy || !!action?.disabled;
  return <View style={[common.card, s.card]}>
    <View style={s.header}>
      <View style={s.identity}>
        <View style={[common.badge, s.badge]}><Text style={s.plan}>{antigravityPlan(account.plan)}</Text></View>
        <Text style={s.email} numberOfLines={1}>{email}</Text>
      </View>
      {action && <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
        hitSlop={4} onPress={() => void manager.perform(action.kind, account.id)}
        style={({ pressed }) => [s.button, account.active ? s.stop : s.good,
          disabled && common.disabled, pressed && common.pressed]}>
        <Text style={[s.buttonText, account.active && s.stopText]}>{action.label}</Text>
      </Pressable>}
      <AccountMenu email={email} account={account} manager={manager} />
    </View>
    <Text style={s.source}>{t('client.officialAccounts.source')}: {accountSourceLabel({
      accountSource: 'antigravity' })}</Text>
    {action?.hint && <Text style={s.muted}>{action.hint}</Text>}
    <Usage usage={account.usage} />
  </View>;
}

const useCard = createThemedStyles(color => ({
  card: { flexDirection: 'column', alignItems: 'stretch', gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  identity: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { backgroundColor: color(colors.mint, 'accentSoft') },
  plan: { ...textMetrics(13, 16), color: color(colors.green, 'accent'), fontWeight: '700' },
  email: { flexShrink: 1, minWidth: 0, ...textMetrics(17, 21), color: color(colors.ink, 'ink'), fontWeight: '700' },
  source: { ...textMetrics(12, 16), color: color(colors.muted, 'muted'), marginTop: -7 },
  button: { paddingHorizontal: 9, minHeight: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  buttonText: { ...textMetrics(14, 19), color: '#fff', fontWeight: '600' },
  stop: { borderWidth: 1, borderColor: color(colors.danger, 'danger') },
  stopText: { color: color(colors.danger, 'danger') },
  section: { gap: 7 },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8 },
  quota: { gap: 3 },
  models: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  heading: { ...textMetrics(14, 19), color: color(colors.ink, 'ink'), fontWeight: '700', flexShrink: 1 },
  body: { ...textMetrics(14, 19), color: color(colors.ink, 'ink') },
  muted: { ...textMetrics(14, 19), color: color(colors.muted, 'muted') },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: color(colors.track, 'elevated') },
  good: { backgroundColor: color(colors.green, 'accent') },
  warning: { backgroundColor: color(colors.warning, 'warning') },
  danger: { backgroundColor: color(colors.danger, 'danger') },
}));
