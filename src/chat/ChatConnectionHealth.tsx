import { useThemeColor } from '../theme/store';
import { HOST_KEYRING_REQUIRED } from '../../vendor/shared/remote-chat/connectionErrors';
import Feather from '@expo/vector-icons/Feather';
import { useRef, useState, type ComponentProps } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import type { AttemptSource } from '../../vendor/shared/remote-chat/connectionAttempts';
import { attemptHeading, useDirectCount } from '../../vendor/shared/remote-chat/useConnectionAttempts';
import { ChatConnectionAttempts } from './ChatConnectionAttempts';
import { displayText, t, useLanguage } from '../i18n';
import { connectionHealth, healthStatusLabels, HEALTH_INLINE_STATUS_MAX_CHARACTERS,
  type HealthStatus, type HealthStep } from '../../vendor/shared/remote-chat/connectionHealth';
import type { ChatState } from './types';
import { ChatDirectAddresses, ChatPublicAddresses } from './ChatConnectionAddresses';
import { useHealthStyles as useCss, healthTones, stepTones } from './connectionHealthStyles';

type IconName = ComponentProps<typeof Feather>['name'];
const stepIcons: Record<HealthStep['id'], IconName> = {
  login: 'user', computer: 'monitor', path: 'share-2', chat: 'message-square',
};
const statusIcons: Record<HealthStatus, IconName> = { ok: 'check', waiting: 'clock', blocked: 'alert-circle' };
const ANDROID_BACK_DUPLICATE_MS = 150;

interface HealthProps {
  state: ChatState;
  attempts?: AttemptSource;
  device?: { online: boolean; name?: string };
  reconnect: () => void;
}

export function ChatConnectionHealth({ close, ...overview }: HealthProps & { close: () => void }) {
  const color = useThemeColor();
  useLanguage();
  const [showAttempts, setShowAttempts] = useState(false);
  const lastBack = useRef(-Infinity);
  const back = () => {
    lastBack.current = performance.now();
    setShowAttempts(false);
  };
  // Android may deliver one Back press through both the dialog key and the system gesture callback.
  // The second callback can arrive after the overview has already replaced the log.
  const hide = () => {
    if (Platform.OS === 'android' && performance.now() - lastBack.current < ANDROID_BACK_DUPLICATE_MS) return;
    close();
  };
  const heading = showAttempts ? attemptHeading(t) : { title: t('client.chatReliability.connectionCheck'),
    subtitle: t('client.chatReliability.checkTheConnectionBetweenThisDeviceAndYourComputer') };
  return <BottomSheet visible {...heading} onBack={showAttempts ? back : undefined} onHide={hide}
    onClose={close} maxWidth={400} fullWidthContent fillHeight={showAttempts}>
    {showAttempts ? <ChatConnectionAttempts source={overview.attempts} /> :
      <IndicatorScrollView label={heading.title} thumbColor={color('#777f84', 'muted')}>
        <HealthOverview {...overview} openAttempts={() => setShowAttempts(true)} />
      </IndicatorScrollView>}
  </BottomSheet>;
}

function HealthOverview({ state, attempts, device, reconnect, openAttempts }: HealthProps & {
  openAttempts: () => void;
}) {
  const css = useCss();
  const color = useThemeColor();
  const health = connectionHealth(state, device);
  const dual = Boolean(useDirectCount(state.mode === 'direct' || state.mode === 'relay' ? attempts : undefined));
  const direct = <ChatDirectAddresses state={state} attempts={attempts} />;
  const tone = healthTones(color)[health.status];
  return <View style={css.content}>
    <View style={[css.summary, { backgroundColor: tone.background }]} accessibilityLiveRegion="polite">
      <View style={[css.summaryIcon, { backgroundColor: tone.color }]}>
        <Feather name={statusIcons[health.status]} size={22} color="#fff" accessible={false} />
      </View>
      <View style={css.copy}>
        <Text style={[css.summaryTitle, { color: tone.color }]}>{displayText(health.title)}</Text>
        <Text style={css.detail}>{displayText(health.description)}</Text>
      </View>
    </View>
    {dual && direct}
    <View style={css.steps}>{health.steps.map(step => <HealthRow key={step.id} step={step} />)}</View>
    <Pressable accessibilityRole="button" onPress={openAttempts}
      accessibilityLabel={t('client.connectionAttempts.entry')}
      style={({ pressed }) => [css.attemptEntry, pressed && css.pressed]}>
      <Feather name="clock" size={18} color={color('#0b8065', 'accent')} accessible={false} />
      <Text style={css.attemptEntryLabel}>{t('client.connectionAttempts.entry')}</Text>
      <Feather name="chevron-right" size={16} color={color('#777f84', 'muted')} accessible={false} />
    </Pressable>
    {!dual && direct}
    <ChatPublicAddresses state={state} />
    <View style={css.note}>
      <Feather name="info" size={22} color={color("#6782df", 'info')} accessible={false} />
      <View style={css.copy}>
        <Text style={css.label}>{displayText(health.nextTitle)}</Text>
        <Text style={css.detail}>{health.next === HOST_KEYRING_REQUIRED && device?.name
          ? t('client.keyring.remoteNamed', { name: device.name }) : displayText(health.next)}</Text>
      </View>
    </View>
    {health.reconnect && <Pressable accessibilityRole="button" onPress={reconnect}
      style={({ pressed }) => [css.button, pressed && css.pressed]}>
      <Feather name="refresh-cw" size={16} color="#fff" accessible={false} />
      <Text style={css.buttonLabel}>{t("client.mobile.reconnect")}</Text>
    </Pressable>}
  </View>;
}

function HealthRow({ step }: { step: HealthStep }) {
  const css = useCss();
  const color = useThemeColor();
  const tone = healthTones(color)[step.status];
  const iconTone = stepTones(color)[step.id];
  const statusLabel = displayText(healthStatusLabels[step.status]);
  const inlineStatus = statusLabel.length <= HEALTH_INLINE_STATUS_MAX_CHARACTERS;
  const badge = <View style={[css.badge, !inlineStatus && css.wideBadge, { backgroundColor: tone.background }]}>
    <View style={[css.badgeIcon, { backgroundColor: tone.color }]}>
      <Feather name={statusIcons[step.status]} size={10} color="#fff" accessible={false} />
    </View>
    <Text style={[css.badgeLabel, { color: tone.color }]}>{statusLabel}</Text>
  </View>;
  return <View style={css.step}>
    <View style={[css.stepIcon, { backgroundColor: iconTone.background }]}>
      <Feather name={stepIcons[step.id]} size={22} color={iconTone.color} accessible={false} />
    </View>
    <View style={css.copy}>
      <Text style={css.label}>{displayText(step.label)}</Text>
      <Text style={css.detail}>{displayText(step.detail)}</Text>
      {!inlineStatus && badge}
    </View>
    {inlineStatus && badge}
  </View>;
}
