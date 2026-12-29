import { Text } from 'react-native';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { SheetInset, SHEET_READABLE_WIDTH } from '../components/SheetScrollView';
import { t } from '../i18n';
import { settingsColors, useStyles } from '../settings/styles';
import { useThemeColor } from '../theme/store';
import { useDeviceStyles } from './styles';
import { useApprovalReady } from './useApprovalReady';
import type { DeviceSetup } from './useDeviceSetup';

export function AdbRootConfirmation({ request, state }: { request: string; state: DeviceSetup }) {
  const styles = useStyles();
  const device = useDeviceStyles();
  const color = useThemeColor();
  const ready = useApprovalReady(request);
  const title = t('client.wifiDebug.adbRootTitle');
  return <BottomSheet visible title={title} onClose={state.cancelAdbRoot} dismissible={!state.working}
    fullWidthContent maxWidth={SHEET_READABLE_WIDTH} actions={[
      { label: t('client.accounts.cancel'), onPress: state.cancelAdbRoot, disabled: state.working },
      { label: t('client.wifiDebug.adbRootConfirm'), tone: 'danger', loading: state.working,
        disabled: !ready || state.working, onPress: () => state.confirmAdbRoot(request) },
    ]}>
    <IndicatorScrollView label={title} thumbColor={color(settingsColors.muted, 'muted')}>
      <SheetInset style={device.inset}>
        <Text accessibilityRole="alert" style={device.caution}>{t('client.wifiDebug.adbRootDetails')}</Text>
        <Text style={styles.detailValue}>{t('client.wifiDebug.adbRootScope')}</Text>
      </SheetInset>
    </IndicatorScrollView>
  </BottomSheet>;
}
