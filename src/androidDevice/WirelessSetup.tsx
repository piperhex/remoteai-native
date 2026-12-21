import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, TextInput, View } from 'react-native';
import type { BottomSheetAction } from '../components/BottomSheet';
import { t } from '../i18n';
import { settingsColors, useStyles } from '../settings/styles';
import { useThemeColor } from '../theme/store';
import { useDeviceStyles } from './styles';
import type { DeviceSetup } from './useDeviceSetup';

export function wirelessAction(state: DeviceSetup): BottomSheetAction {
  if (state.manual) return {
    label: t('client.wifiDebug.pair'), disabled: state.validPort === null || state.code.length !== 6,
    onPress: state.pair,
  };
  if (state.step === 'connect') return {
    label: t('client.wifiDebug.connect'), disabled: state.validPort === null, onPress: state.connect,
  };
  if (state.needsWireless) return { label: t('client.wifiDebug.settings'), onPress: state.openSettings };
  if (state.searching) return { label: t('client.wifiDebug.openWireless'), onPress: state.openSettings };
  return {
    label: t(state.notificationsEnabled ? 'client.wifiDebug.openWireless' : 'client.wifiDebug.allowNotifications'),
    onPress: state.begin,
  };
}

interface ActionProps { label: string; onPress: () => void; disabled: boolean }

function Action({ label, onPress, disabled }: ActionProps) {
  const styles = useStyles();
  const device = useDeviceStyles();
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [device.secondary, (pressed || disabled) && styles.pressed]}>
    <Text style={device.secondaryText}>{label}</Text>
  </Pressable>;
}

function GuideStep({ index, title, detail, done }: {
  index: number; title: string; detail?: string; done?: boolean;
}) {
  const styles = useStyles();
  const device = useDeviceStyles();
  const color = useThemeColor();
  return <View style={device.guideStep}>
    {done ? <Ionicons name="checkmark-circle" size={24} color={color('#08745d', 'accent')} />
      : <Text style={device.stepNumber}>{index}</Text>}
    <View style={device.choiceText}>
      <Text style={styles.detailLabel}>{title}</Text>
      {detail && <Text style={styles.hint}>{detail}</Text>}
    </View>
  </View>;
}

function PairingGuide({ state }: { state: DeviceSetup }) {
  const device = useDeviceStyles();
  const { working, wirelessEnabled, notificationsEnabled, pairingStage } = state;
  const instructions = {
    searching: 'client.wifiDebug.searching', ready: 'client.wifiDebug.replyHint',
    pairing: 'client.wifiDebug.pending', connecting: 'client.wifiDebug.searchConnection',
  } as const;
  return <>
    <View style={device.guide}>
      <GuideStep index={1} done={wirelessEnabled === true}
        title={t(wirelessEnabled ? 'client.wifiDebug.wirelessOn' : 'client.wifiDebug.enable')}
        detail={!wirelessEnabled ? t('client.wifiDebug.enableHint') : undefined} />
      <GuideStep index={2} done={notificationsEnabled}
        title={t(notificationsEnabled ? 'client.wifiDebug.notificationsOn' : 'client.wifiDebug.allowNotifications')}
        detail={!state.needsWireless && !notificationsEnabled ? t('client.wifiDebug.notificationHint') : undefined} />
      <GuideStep index={3} title={t('client.wifiDebug.reply')}
        detail={state.needsWireless ? undefined :
          t(pairingStage ? instructions[pairingStage] : 'client.wifiDebug.firstPair')} />
    </View>
    {state.searching && <Action label={t('client.wifiDebug.stopSearch')} disabled={working}
      onPress={state.stopSearch} />}
    {state.needsWireless && <Action label={t('client.wifiDebug.continue')} disabled={working}
      onPress={state.confirmWireless} />}
    <View style={device.alternatives}>
      <Action label={t('client.wifiDebug.manual')} disabled={working} onPress={() => state.navigate('manual')} />
      <Action label={t('client.wifiDebug.portOnly')} disabled={working} onPress={() => state.navigate('connect')} />
    </View>
  </>;
}

function NumberField({ label, value, change, secret, disabled }: {
  label: string; value: string; change: (next: string) => void; secret?: boolean; disabled: boolean;
}) {
  const styles = useStyles();
  const device = useDeviceStyles();
  const color = useThemeColor();
  return <View style={device.group}>
    <Text style={styles.detailLabel}>{label}</Text>
    <TextInput accessibilityLabel={label} style={styles.input} value={value} keyboardType="number-pad"
      secureTextEntry={secret} autoComplete="off" importantForAutofill="no" editable={!disabled}
      placeholder={!secret ? t('client.wifiDebug.auto') : undefined}
      placeholderTextColor={color(settingsColors.muted, 'muted')}
      maxLength={secret ? 6 : 5} onChangeText={text => { if (/^\d*$/.test(text)) change(text); }} />
  </View>;
}

function ManualPairing({ state }: { state: DeviceSetup }) {
  const styles = useStyles();
  const { working, code, number, setPairPort, setCode } = state;
  return <>
    {state.notificationsEnabled === false && <Action label={t('client.wifiDebug.openNotifications')}
      disabled={working} onPress={state.openNotifications} />}
    <Text style={styles.detailValue}>{t('client.wifiDebug.manualHint')}</Text>
    <NumberField label={t('client.wifiDebug.code')} value={code} change={setCode} secret disabled={working} />
    <NumberField label={t('client.wifiDebug.pairPort')} value={number} change={setPairPort} disabled={working} />
    <Action label={t('client.wifiDebug.openWireless')} disabled={working} onPress={state.openSettings} />
  </>;
}

function Reconnect({ state }: { state: DeviceSetup }) {
  const styles = useStyles();
  const { working, number, setConnectionPort } = state;
  return <>
    {state.paired && <Text style={styles.detailLabel}>{t('client.wifiDebug.paired')}</Text>}
    {state.needsWireless && <>
      <Text style={styles.detailValue}>{t('client.wifiDebug.reconnectHint')}</Text>
      <Action label={t('client.wifiDebug.settings')} disabled={working} onPress={state.openSettings} />
    </>}
    {state.customPort ? <>
      <Text style={styles.detailValue}>{t('client.wifiDebug.portHint')}</Text>
      <NumberField label={t('client.wifiDebug.port')} value={number} change={setConnectionPort} disabled={working} />
    </> : <Action label={t('client.wifiDebug.enterPort')} onPress={state.showPort} disabled={working} />}
    <Action label={t('client.wifiDebug.pairAgain')} disabled={working} onPress={() => state.navigate('start')} />
  </>;
}

export function WirelessSetup({ state }: { state: DeviceSetup }) {
  const styles = useStyles();
  const device = useDeviceStyles();
  const warn = state.wifiActive === false && !state.wirelessEnabled && !state.searching;
  return <>
    {warn && <View style={device.group}>
      <Text style={styles.detailLabel}>{t('client.wifiDebug.wifiMissing')}</Text>
      <Action label={t('client.wifiDebug.openWifi')} onPress={state.openWifi} disabled={state.working} />
    </View>}
    {state.step === 'start' && <PairingGuide state={state} />}
    {state.manual && <ManualPairing state={state} />}
    {state.step === 'connect' && <Reconnect state={state} />}
    {!!state.number && state.validPort === null &&
      <Text style={styles.error}>{t('client.wifiDebug.invalidPort')}</Text>}
    {!state.manual && <Text style={styles.hint}>{t('client.wifiDebug.onDevice')}</Text>}
  </>;
}
