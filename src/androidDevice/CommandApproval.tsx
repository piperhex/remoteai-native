import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { SheetInset, SHEET_READABLE_WIDTH } from '../components/SheetScrollView';
import { t } from '../i18n';
import { settingsColors, useStyles } from '../settings/styles';
import { useThemeColor } from '../theme/store';
import { setApprovalChoice, type ApprovalPolicy } from './bridge';
import { useDeviceStyles } from './styles';
import { useApprovalGuard } from './useApprovalGuard';

type Choice = ApprovalPolicy['choice'];
export interface ApprovalReview {
  policy: ApprovalPolicy;
  choice: Exclude<Choice, 'ask'>;
}
const labels = {
  ask: 'client.wifiDebug.askEach',
  session: 'client.wifiDebug.allowAll',
  always: 'client.wifiDebug.allowAlways',
} as const;

function approvalDurationHint(choice: ApprovalReview['choice']) {
  return t(choice === 'always' ? 'client.wifiDebug.allowAlwaysHint' : 'client.wifiDebug.allowAllReset');
}

export function CommandApproval({ policy, online, disabled, review }: {
  policy?: ApprovalPolicy; online: boolean;
  disabled: boolean; review: (request: ApprovalReview) => void;
}) {
  const styles = useStyles();
  const device = useDeviceStyles();
  const color = useThemeColor();
  const title = t('client.wifiDebug.approvalMode');
  const choices: Choice[] = ['ask', 'session', 'always'];
  const selected = policy?.choice ?? 'ask';
  const choose = (choice: Choice) => {
    if (!policy || disabled) return;
    if (choice === 'ask' || selected === choice) setApprovalChoice(policy, choice);
    else review({ policy, choice });
  };

  return <View style={device.group}>
    <Text style={styles.detailLabel}>{title}</Text>
    <View accessibilityRole="radiogroup" accessibilityLabel={title} style={device.choices}>
      {choices.map(choice => {
        const label = t(labels[choice]);
        const checked = selected === choice;
        const inactive = disabled || !policy || (!online && choice !== 'ask');
        return <Pressable key={choice} accessibilityRole="radio" accessibilityLabel={label}
          accessibilityState={{ checked, disabled: inactive }} disabled={inactive} onPress={() => choose(choice)}
          style={({ pressed }) => [styles.themeOption, device.choice, choice !== 'ask' && device.nextChoice,
            (pressed || (inactive && !checked)) && styles.pressed]}>
          <Ionicons name={checked ? 'radio-button-on' : 'radio-button-off'} size={21}
            color={checked ? color('#08745d', 'accent') : color(settingsColors.muted, 'muted')} />
          <Text style={[checked ? styles.detailLabel : device.choiceLabel, device.choiceText]}>{label}</Text>
        </Pressable>;
      })}
    </View>
    {selected === 'session' && <Text accessibilityLiveRegion="polite" style={styles.hint}>
      {approvalDurationHint(selected)}
    </Text>}
  </View>;
}

export function AllowAllConfirmation({ review, close }: { review: ApprovalReview; close: () => void }) {
  const styles = useStyles();
  const device = useDeviceStyles();
  const color = useThemeColor();
  const { policy, choice } = review;
  const guard = useApprovalGuard(review, policy.mode === 'root' ? 'root' : 'tap');
  const backgroundTitle = policy.mode === 'adb' ? 'client.wifiDebug.allowAdbBackgroundTitle'
    : 'client.wifiDebug.allowAlwaysTitle';
  const title = t(choice === 'always' ? backgroundTitle : 'client.wifiDebug.allowAllTitle');
  return <BottomSheet visible title={title} onClose={close} hideCloseButton={policy.mode === 'root'}
    fullWidthContent maxWidth={SHEET_READABLE_WIDTH}
    actions={[
      { label: t('client.accounts.cancel'), onPress: close },
      { label: t(labels[choice]), ...guard, tone: 'danger',
        onPress: () => { setApprovalChoice(policy, choice); close(); } },
    ]}>
    <IndicatorScrollView label={title} thumbColor={color(settingsColors.muted, 'muted')}>
      <SheetInset style={device.inset}>
        <Text style={styles.detailLabel}>{t('client.wifiDebug.allowAllDetails')}</Text>
        <Text style={device.caution}>
          {t(policy.mode === 'root' ? 'client.wifiDebug.rootHint' : 'client.wifiDebug.consent')}
        </Text>
        <Text style={styles.hint}>{approvalDurationHint(choice)}</Text>
      </SheetInset>
    </IndicatorScrollView>
  </BottomSheet>;
}
