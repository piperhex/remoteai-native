import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { BottomSheet, type BottomSheetAction } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { SheetInset, SHEET_READABLE_WIDTH } from '../components/SheetScrollView';
import { t, useLanguage } from '../i18n';
import { settingsColors, useStyles } from '../settings/styles';
import { useThemeColor } from '../theme/store';
import { AdbRootConfirmation } from './AdbRootConfirmation';
import { canPair } from './bridge';
import { AllowAllConfirmation, CommandApproval, type ApprovalReview } from './CommandApproval';
import { DeviceSettingsAction } from './DeviceSettingsAction';
import type { DevicePanel } from './panels';
import { useDeviceStyles } from './styles';
import { useDeviceSetup, type DeviceSetup } from './useDeviceSetup';
import { WirelessSetup, wirelessAction } from './WirelessSetup';

function primaryAction(state: DeviceSetup): BottomSheetAction | undefined {
  if (state.connected) return {
    label: t(state.wireless ? 'client.wifiDebug.disconnect' : 'client.wifiDebug.rootOff'),
    onPress: state.disconnect,
  };
  if (state.blocked) return;
  if (state.root) return { label: t('client.wifiDebug.rootOn'), tone: 'danger', onPress: state.enableRoot };
  if (!canPair) return;
  return wirelessAction(state);
}

function connectionStatus(state: DeviceSetup) {
  if (!state.wireless) return t('client.wifiDebug.root');
  const key = state.mode === 'root' ? 'client.wifiDebug.adbRootConnected' : 'client.wifiDebug.connected';
  return t(key, { port: state.port });
}

function ConnectionHint({ state }: { state: DeviceSetup }) {
  const styles = useStyles();
  if (state.approval?.choice !== 'always') {
    return state.online ? <Text style={styles.hint}>{t('client.wifiDebug.ready')}</Text> : null;
  }
  const background = state.commandBackground;
  const messages = {
    starting: 'client.wifiDebug.rootBackgroundStarting',
    active: 'client.wifiDebug.rootBackgroundReady',
    locked: 'client.wifiDebug.rootBackgroundReady',
    notifications: 'client.wifiDebug.rootBackgroundNotifications',
    unavailable: 'client.wifiDebug.rootBackgroundUnavailable',
  } as const;
  return <>
    <Text style={styles.hint} accessibilityLiveRegion="polite">{t(messages[background ?? 'unavailable'])}</Text>
    {background === 'notifications' && <DeviceSettingsAction label={t('client.wifiDebug.openNotifications')}
      onPress={state.openNotifications} disabled={state.working} />}
    {state.online && <Text style={styles.hint}>{t('client.wifiDebug.selectDevice')}</Text>}
  </>;
}

export function DeviceSettingsSheet({ panel, onClose }: { panel: DevicePanel; onClose: () => void }) {
  useLanguage();
  const styles = useStyles();
  const device = useDeviceStyles();
  const color = useThemeColor();
  const state = useDeviceSetup(panel);
  const [review, setReview] = useState<ApprovalReview>();
  const { root, connected, blocked, mode, step, message, online, secure } = state;
  if (state.setup && !state.pairing && state.adbRootRequest) {
    return <AdbRootConfirmation request={state.adbRootRequest} state={state} />;
  }
  if (connected && review && review.policy === state.approval && !state.working) {
    return <AllowAllConfirmation review={review} close={() => setReview(undefined)} />;
  }
  const title = t(root ? 'client.wifiDebug.root' : 'client.wifiDebug.title');
  const button = primaryAction(state);
  return <BottomSheet visible title={title} onClose={onClose} dismissible={!state.working}
    onBack={state.back ? () => state.navigate('start') : undefined} fullWidthContent maxWidth={SHEET_READABLE_WIDTH}
    actions={button ? [{ tone: 'primary', ...button, loading: state.working }] : []}>
    <IndicatorScrollView key={step + mode} label={title} thumbColor={color(settingsColors.muted, 'muted')}>
      <SheetInset style={device.inset}>
        {state.setup && state.busy && step === 'connect' &&
          <Text accessibilityLiveRegion="polite" style={styles.detailLabel}>{t('client.wifiDebug.checking')}</Text>}
        {message && <Text accessibilityRole="alert" style={styles.error}>{t(message)}</Text>}
        {connected && <>
          <View style={device.status}>
            <Ionicons name="checkmark-circle" size={22} color={color('#08745d', 'accent')} />
            <Text style={device.statusLabel}>{connectionStatus(state)}</Text>
          </View>
          <CommandApproval policy={state.approval} online={online}
            disabled={state.working} review={setReview} />
          <ConnectionHint state={state} />
        </>}
        {blocked && <Text style={styles.detailLabel}>
          {t(root ? 'client.wifiDebug.adbActive' : 'client.wifiDebug.rootActive')}</Text>}
        {(root || mode === 'root') && <>
          <Text style={device.caution}>{t('client.wifiDebug.rootHint')}</Text>
          {state.approval?.choice !== 'always' &&
            <Text style={styles.hint}>{t('client.wifiDebug.rootSession')}</Text>}
        </>}
        {!root && !canPair && <Text style={styles.detailLabel}>{t('client.wifiDebug.unsupported')}</Text>}
        {state.setup && <>
          {panel === 'required' && !message && <Text style={device.caution}>{t('client.wifiDebug.required')}</Text>}
          <WirelessSetup state={state} />
        </>}
        {!root && step === 'start' && !connected && !blocked
          && <Text style={styles.hint}>{t('client.wifiDebug.basicHelp')}</Text>}
        {!root && canPair && !blocked && mode !== 'root' &&
          <Text style={styles.hint}>{t('client.wifiDebug.consent')}</Text>}
        {!online && <Text style={styles.hint}>
          {t(secure ? 'client.wifiDebug.offline' : 'client.wifiDebug.secure')}</Text>}
      </SheetInset>
    </IndicatorScrollView>
  </BottomSheet>;
}
