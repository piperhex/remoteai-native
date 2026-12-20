import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { BottomSheet, type BottomSheetAction } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { SheetInset, SHEET_READABLE_WIDTH } from '../components/SheetScrollView';
import { t, useLanguage } from '../i18n';
import { settingsColors, useStyles } from '../settings/styles';
import { useThemeColor } from '../theme/store';
import { canPair, type ApprovalPolicy } from './bridge';
import { AllowAllConfirmation, CommandApproval } from './CommandApproval';
import type { DevicePanel } from './panels';
import { useDeviceStyles } from './styles';
import { useDeviceSetup, type DeviceSetup } from './useDeviceSetup';

function primaryAction(state: DeviceSetup): BottomSheetAction | undefined {
  if (state.connected) return {
    label: t(state.root ? 'client.wifiDebug.rootOff' : 'client.wifiDebug.disconnect'),
    onPress: state.disconnect,
  };
  if (state.blocked) return;
  if (state.root) return { label: t('client.wifiDebug.rootOn'), tone: 'danger', onPress: state.enableRoot };
  if (!canPair) return;
  if (state.step === 'start') return { label: t('client.wifiDebug.settings'), onPress: state.begin };
  if (state.manual) return { label: t('client.wifiDebug.pair'), disabled: !state.validPort || state.code.length !== 6,
    onPress: state.pair };
  return { label: t('client.wifiDebug.connect'), disabled: state.validPort === null, onPress: state.connect };
}

function SetupForm({ state }: { state: DeviceSetup }) {
  const styles = useStyles();
  const device = useDeviceStyles();
  const color = useThemeColor();
  const { manual, working, code, number, validPort, navigate } = state;
  function secondary(label: string, onPress: () => void) {
    return <Pressable accessibilityRole="button" disabled={working} onPress={onPress}
      style={({ pressed }) => [device.secondary, (pressed || working) && styles.pressed]}>
      <Text style={device.secondaryText}>{label}</Text>
    </Pressable>;
  }
  function field(label: string, value: string, change: (text: string) => void, secret = false) {
    return <View style={device.group}>
      <Text style={styles.detailLabel}>{label}</Text>
      <TextInput accessibilityLabel={label} style={styles.input} value={value} keyboardType="number-pad"
        secureTextEntry={secret} autoComplete="off" importantForAutofill="no" editable={!working}
        placeholder={!manual ? t('client.wifiDebug.auto') : undefined}
        placeholderTextColor={color(settingsColors.muted, 'muted')}
        maxLength={secret ? 6 : 5} onChangeText={text => { if (/^\d*$/.test(text)) change(text); }} />
    </View>;
  }

  if (state.step === 'start') return <>
    <Text style={styles.detailLabel}>{t('client.wifiDebug.enable')}</Text>
    <Text style={styles.detailValue}>{t('client.wifiDebug.firstPair')}</Text>
    {secondary(t('client.wifiDebug.manual'), () => navigate('manual'))}
    {secondary(t('client.wifiDebug.portOnly'), () => navigate('connect'))}
  </>;
  return <>
    {manual ? <>
      <Text style={styles.detailValue}>{t('client.wifiDebug.manualHint')}</Text>
      {field(t('client.wifiDebug.pairPort'), number, state.setPairPort)}
      {field(t('client.wifiDebug.code'), code, state.setCode, true)}
      {secondary(t('client.wifiDebug.settings'), state.openSettings)}
    </> : <>
      {state.paired && <Text style={styles.detailLabel}>{t('client.wifiDebug.paired')}</Text>}
      <Text style={styles.detailValue}>{t('client.wifiDebug.portHint')}</Text>
      {field(t('client.wifiDebug.port'), number, state.setConnectionPort)}
      {secondary(t('client.wifiDebug.pairAgain'), () => navigate('start'))}
    </>}
    {!!number && validPort === null && <Text style={styles.error}>{t('client.wifiDebug.invalidPort')}</Text>}
  </>;
}

export function DeviceSettingsSheet({ panel, onClose }: { panel: DevicePanel; onClose: () => void }) {
  useLanguage();
  const styles = useStyles();
  const device = useDeviceStyles();
  const color = useThemeColor();
  const state = useDeviceSetup(panel);
  const [review, setReview] = useState<ApprovalPolicy>();
  const { root, connected, blocked, mode, step, port, message, online, secure } = state;
  if (connected && review && review === state.approval && !state.working) {
    return <AllowAllConfirmation policy={review} close={() => setReview(undefined)} />;
  }
  const title = t(root ? 'client.wifiDebug.root' : 'client.wifiDebug.title');
  const button = primaryAction(state);
  return <BottomSheet visible title={title} onClose={onClose} dismissible={!state.busy}
    onBack={state.back ? () => state.navigate('start') : undefined} fullWidthContent maxWidth={SHEET_READABLE_WIDTH}
    actions={button ? [{ tone: 'primary', ...button, loading: state.working }] : []}>
    <IndicatorScrollView key={step + mode} label={title} thumbColor={color(settingsColors.muted, 'muted')}>
      <SheetInset style={device.inset}>
        {state.pairing && <Text style={styles.detailLabel}>{t('client.wifiDebug.pending')}</Text>}
        {message && <Text accessibilityRole="alert" style={styles.error}>{t(message)}</Text>}
        {connected && <>
          <View style={device.status}>
            <Ionicons name="checkmark-circle" size={22} color={color('#08745d', 'accent')} />
            <Text style={device.statusLabel}>{root ? t('client.wifiDebug.root')
              : t('client.wifiDebug.connected', { port })}</Text>
          </View>
          <CommandApproval policy={state.approval} disabled={state.working} review={setReview} />
          <Text style={styles.hint}>{t('client.wifiDebug.ready')}</Text>
        </>}
        {blocked && <Text style={styles.detailLabel}>
          {t(root ? 'client.wifiDebug.adbActive' : 'client.wifiDebug.rootActive')}</Text>}
        {root && <>
          <Text style={device.caution}>{t('client.wifiDebug.rootHint')}</Text>
          <Text style={styles.hint}>{t('client.wifiDebug.rootSession')}</Text>
        </>}
        {!root && !canPair && <Text style={styles.detailLabel}>{t('client.wifiDebug.unsupported')}</Text>}
        {state.setup && <>
          {panel === 'required' && !message && <Text style={device.caution}>{t('client.wifiDebug.required')}</Text>}
          <SetupForm state={state} />
        </>}
        {!root && step === 'start' && !connected && !blocked
          && <Text style={styles.hint}>{t('client.wifiDebug.basicHelp')}</Text>}
        {!root && canPair && !blocked && <Text style={styles.hint}>{t('client.wifiDebug.consent')}</Text>}
        {!online && <Text style={styles.hint}>
          {t(secure ? 'client.wifiDebug.offline' : 'client.wifiDebug.secure')}</Text>}
      </SheetInset>
    </IndicatorScrollView>
  </BottomSheet>;
}
