import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { SheetInset, SHEET_READABLE_WIDTH } from '../components/SheetScrollView';
import { t, useLanguage } from '../i18n';
import { settingsColors, useStyles } from '../settings/styles';
import { useThemeColor } from '../theme/store';
import type { DeviceApproval } from './protocol';
import { useDeviceStyles } from './styles';

const actionLabels = {
  info: 'client.wifiDebug.inspect', settings: 'client.wifiDebug.openSystem',
  wifi: 'client.wifiDebug.openWifi', developer: 'client.wifiDebug.settings',
} as const;

export function ApprovalSheet({ request, decide }: { request: DeviceApproval; decide: (allow: boolean) => void }) {
  useLanguage();
  const color = useThemeColor();
  const styles = useStyles();
  const device = useDeviceStyles();
  const [ready, setReady] = useState(false);
  // A request can arrive while the user is tapping another control.
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 900);
    return () => clearTimeout(timer);
  }, [request]);
  const shell = request.action === 'shell';
  const root = shell && request.mode === 'root';
  const title = t(shell ? 'client.wifiDebug.approveTitle' : 'client.wifiDebug.actionTitle');
  const deny = () => decide(false);
  return <BottomSheet visible title={title} onClose={deny} fullWidthContent maxWidth={SHEET_READABLE_WIDTH}
    actions={[
      { label: t('client.chat.deny'), onPress: deny },
      { label: t('client.wifiDebug.approve'), onPress: () => decide(true),
        disabled: !ready, tone: root ? 'danger' : 'primary' },
    ]}>
    <IndicatorScrollView label={title} thumbColor={color(settingsColors.muted, 'muted')}>
      <SheetInset style={device.inset}>
        {request.action === 'shell' ? <>
          <Text style={root ? device.caution : styles.detailLabel}>
            {t(root ? 'client.wifiDebug.root' : 'client.wifiDebug.title')}
          </Text>
          {root && <Text style={styles.hint}>{t('client.wifiDebug.rootHint')}</Text>}
          {request.cwd && <>
            <Text style={styles.detailLabel}>{t('client.shared.workingDirectory')}</Text>
            <Text selectable style={device.code}>{request.cwd}</Text>
          </>}
          <Text selectable style={device.code}>{request.command}</Text>
        </> : <Text style={styles.detailLabel}>{t(actionLabels[request.action])}</Text>}
        {shell && <Text style={styles.hint}>{t('client.wifiDebug.approveHint')}</Text>}
        {!shell && request.action !== 'info' && <Text style={styles.hint}>{t('client.wifiDebug.basicHelp')}</Text>}
      </SheetInset>
    </IndicatorScrollView>
  </BottomSheet>;
}
