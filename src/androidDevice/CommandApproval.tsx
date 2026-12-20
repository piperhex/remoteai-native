import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { SheetInset, SHEET_READABLE_WIDTH } from '../components/SheetScrollView';
import { t } from '../i18n';
import { settingsColors, useStyles } from '../settings/styles';
import { useThemeColor } from '../theme/store';
import { setAllowAll, type ApprovalPolicy } from './bridge';
import { useDeviceStyles } from './styles';
import { useApprovalReady } from './useApprovalReady';

export function CommandApproval({ policy, disabled, review }: {
  policy?: ApprovalPolicy; disabled: boolean; review: (scope: ApprovalPolicy) => void;
}) {
  const styles = useStyles();
  const device = useDeviceStyles();
  const color = useThemeColor();
  const title = t('client.wifiDebug.approvalMode');
  const automatic = !!policy?.allowAll;
  const choose = (allow: boolean) => {
    if (!policy || disabled || automatic === allow) return;
    if (allow) review(policy);
    else setAllowAll(policy, false);
  };

  return <View style={device.group}>
    <Text style={styles.detailLabel}>{title}</Text>
    <View accessibilityRole="radiogroup" accessibilityLabel={title} style={device.choices}>
      {[false, true].map(allow => {
        const label = t(allow ? 'client.wifiDebug.allowAll' : 'client.wifiDebug.askEach');
        const checked = automatic === allow;
        const inactive = disabled || !policy;
        return <Pressable key={String(allow)} accessibilityRole="radio" accessibilityLabel={label}
          accessibilityState={{ checked, disabled: inactive }} disabled={inactive} onPress={() => choose(allow)}
          style={({ pressed }) => [styles.themeOption, device.choice, allow && device.nextChoice,
            (pressed || (inactive && !checked)) && styles.pressed]}>
          <Ionicons name={checked ? 'radio-button-on' : 'radio-button-off'} size={21}
            color={checked ? color('#08745d', 'accent') : color(settingsColors.muted, 'muted')} />
          <Text style={[checked ? styles.detailLabel : device.choiceLabel, device.choiceText]}>{label}</Text>
        </Pressable>;
      })}
    </View>
    {automatic && <Text accessibilityLiveRegion="polite" style={styles.hint}>
      {t('client.wifiDebug.allowAllReset')}
    </Text>}
  </View>;
}

export function AllowAllConfirmation({ policy, close }: { policy: ApprovalPolicy; close: () => void }) {
  const styles = useStyles();
  const device = useDeviceStyles();
  const color = useThemeColor();
  const ready = useApprovalReady(policy);
  const title = t('client.wifiDebug.allowAllTitle');
  return <BottomSheet visible title={title} onClose={close} fullWidthContent maxWidth={SHEET_READABLE_WIDTH}
    actions={[
      { label: t('client.accounts.cancel'), onPress: close },
      { label: t('client.wifiDebug.allowAll'), disabled: !ready, tone: 'danger',
        onPress: () => { setAllowAll(policy, true); close(); } },
    ]}>
    <IndicatorScrollView label={title} thumbColor={color(settingsColors.muted, 'muted')}>
      <SheetInset style={device.inset}>
        <Text style={styles.detailLabel}>{t('client.wifiDebug.allowAllDetails')}</Text>
        <Text style={device.caution}>
          {t(policy.mode === 'root' ? 'client.wifiDebug.rootHint' : 'client.wifiDebug.consent')}
        </Text>
        <Text style={styles.hint}>{t('client.wifiDebug.allowAllReset')}</Text>
      </SheetInset>
    </IndicatorScrollView>
  </BottomSheet>;
}
