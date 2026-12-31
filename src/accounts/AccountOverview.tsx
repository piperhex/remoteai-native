import type { ReactNode } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, Text, View, useWindowDimensions, type ScrollViewProps } from 'react-native';
import { compactUsageUpdated } from '../../vendor/shared/accounts/format';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { t, useLanguage } from '../i18n';
import { useThemeColor } from '../theme/store';
import { accountColors as colors, useStyles } from './styles';

interface AccountOverviewProps {
  accountCount: number;
  onlineDeviceCount: number;
  updatedAt: string | null;
  computer: ReactNode;
  refreshBusy: boolean;
  refreshingUsage: boolean;
  consumingQuota: boolean;
  canConsumeQuota: boolean;
  privateMode: boolean;
  onTogglePrivacy: () => void;
  onAddAccount: () => void;
  onRefreshUsage: () => void;
  onConsumeQuota: () => void;
}

export function AccountList({ children, refreshControl }: Pick<ScrollViewProps, 'children' | 'refreshControl'>) {
  const styles = useStyles();
  useLanguage();
  return <View style={styles.page}>
    <IndicatorScrollView label={t('client.accounts.accounts')} thumbColor={styles.updatedText.color}
      fill refreshControl={refreshControl}>
      <View style={styles.scroll}>{children}</View>
    </IndicatorScrollView>
  </View>;
}

export function AccountListStatus({ loading }: { loading: boolean }) {
  const styles = useStyles();
  const color = useThemeColor();
  useLanguage();
  return <View style={[styles.card, styles.status]} accessibilityLiveRegion="polite">
    {loading ? <ActivityIndicator size="large" color={color(colors.green, 'accent')} />
      : <Text style={styles.emptyTitle}>{t('client.mobile.noAccountsToDisplayYet')}</Text>}
    <Text style={styles.statusText}>{loading ? t('client.mobile.loadingAccountOverview')
      : t('client.mobile.tapAddAccountAndAuthorizeWithChatgptToViewThe')}</Text>
  </View>;
}

function OverviewHeading({ privateMode, onTogglePrivacy, onAddAccount }: AccountOverviewProps) {
  const styles = useStyles();
  const color = useThemeColor();
  const privacyLabel = privateMode ? t('client.accounts.showAccountEmails') : t('client.accounts.hideAccountEmails');
  return <View style={styles.headingRow}>
    <View style={styles.titleGroup}>
      <Text accessibilityRole="header" style={styles.heading}>{t('client.accounts.accounts')}</Text>
      <Pressable accessibilityRole="button" onPress={onTogglePrivacy} accessibilityLabel={privacyLabel}
        hitSlop={4} style={({ pressed }) => [styles.privacyButton, pressed && styles.pressed]}>
        <Ionicons name={privateMode ? 'eye-off-outline' : 'eye-outline'} size={19}
          color={color(colors.muted, 'muted')} />
      </Pressable>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={t('client.accounts.addAccount')}
      onPress={onAddAccount} hitSlop={4} style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
      <Ionicons name="add" size={20} color="#fff" />
      <Text style={styles.addText}>{t('client.accounts.addAccount')}</Text>
    </Pressable>
  </View>;
}

function OverviewStats({ accountCount, onlineDeviceCount, updatedAt }: AccountOverviewProps) {
  const language = useLanguage();
  const color = useThemeColor();
  const styles = useStyles();
  const { width, fontScale } = useWindowDimensions();
  const tight = width <= INLINE_TOOLBAR_WIDTH * fontScale;
  const stat = [styles.stat, tight && styles.tightStat];
  return <View style={styles.overviewRow}>
    <View style={[styles.totals, tight && styles.tightTotals]}>
      <View style={stat}>
        <Ionicons name="people" size={20} color={color(colors.green, 'accent')} />
        <Text style={styles.statText}>{t('client.accounts.summaryCount', { count: accountCount })}</Text>
      </View>
      {!tight && <View style={styles.divider} />}
      <View style={stat}>
        <Ionicons name="laptop-outline" size={20} color={color(colors.muted, 'muted')} />
        <Text style={styles.statText}>{t('client.accounts.summaryOnline', { count: onlineDeviceCount })}</Text>
      </View>
    </View>
    <Text style={styles.updatedText}>{compactUsageUpdated(updatedAt, language)}</Text>
  </View>;
}

const INLINE_TOOLBAR_WIDTH = 320;
const INLINE_LONG_LABELS_WIDTH = 480;
const INLINE_ENGLISH_ACTIONS_WIDTH = 235;
const FULL_ACTION_SPACING_WIDTH = 182; // 13 em at the default 14 px scale.

function OverviewActions(props: AccountOverviewProps) {
  const styles = useStyles();
  const color = useThemeColor();
  const { width, fontScale } = useWindowDimensions();
  const language = useLanguage();
  const scaledWidth = width / fontScale;
  const stack = scaledWidth < (language === 'ru' ? INLINE_LONG_LABELS_WIDTH : INLINE_TOOLBAR_WIDTH);
  const separate = (language === 'ru' && scaledWidth < INLINE_TOOLBAR_WIDTH)
    || (language === 'en' && scaledWidth < INLINE_ENGLISH_ACTIONS_WIDTH);
  const tight = width - 2 * styles.scroll.paddingHorizontal < FULL_ACTION_SPACING_WIDTH * fontScale;
  const iconSize = tight ? 16 : 18;
  const actionLayout = [separate && styles.fullWidthAction, tight && styles.tightAction];
  const refreshDisabled = props.refreshBusy || props.accountCount === 0;
  const consumeDisabled = props.refreshBusy || !props.canConsumeQuota;
  const accent = color(colors.action, 'accent');
  return <View style={[styles.toolbar, stack && styles.stackedToolbar]}>
    {props.computer}
    <View style={[styles.actions, stack && styles.stackedActions, separate && styles.verticalActions]}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.mobile.consumeQuota')}
        disabled={consumeDisabled} onPress={props.onConsumeQuota}
        style={({ pressed }) => [styles.action, styles.consume, actionLayout,
          pressed && styles.pressed, consumeDisabled && !props.consumingQuota && styles.disabled]}>
        {props.consumingQuota ? <ActivityIndicator color={accent} size="small" /> : <>
          <Ionicons name="flash" size={iconSize} color={color('#ffbd21', 'warning')} />
          <Text style={styles.consumeText}>{t('client.mobile.consumeQuota')}</Text>
        </>}
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.accounts.refreshAllUsage')}
        disabled={refreshDisabled} onPress={props.onRefreshUsage}
        style={({ pressed }) => [styles.action, styles.refresh, actionLayout,
          pressed && styles.pressed, refreshDisabled && !props.refreshingUsage && styles.disabled]}>
        {props.refreshingUsage ? <ActivityIndicator color={accent} size="small" /> : <>
          <Ionicons name="sync-outline" size={iconSize} color={accent} />
          <Text style={styles.refreshText}>{t('client.accounts.refreshAllUsage')}</Text>
        </>}
      </Pressable>
    </View>
  </View>;
}

export function AccountOverview(props: AccountOverviewProps) {
  const styles = useStyles();
  useLanguage();
  return <View style={styles.overview}>
    <OverviewHeading {...props} />
    <OverviewStats {...props} />
    <OverviewActions {...props} />
  </View>;
}
