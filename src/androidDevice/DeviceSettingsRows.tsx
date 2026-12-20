import { View } from 'react-native';
import { t, useLanguage } from '../i18n';
import { SettingsRow } from '../settings/SettingsRow';
import { settingsColors, useStyles } from '../settings/styles';
import { useThemeColor } from '../theme/store';
import { canUseRoot, isAndroid, useDeviceAccess } from './bridge';
import { useDevicePanel } from './panels';

export function DeviceSettingsRows() {
  const styles = useStyles();
  const color = useThemeColor();
  const show = useDevicePanel();
  const { mode } = useDeviceAccess();
  useLanguage();
  if (!isAndroid) return null;
  return <View style={styles.group}>
    <SettingsRow label={t('client.wifiDebug.entry')} icon="wifi-outline"
      value={mode === 'adb' ? t('client.mobile.connected') : t('client.mobile.notConnected')}
      color={color(settingsColors.blue, 'info')} background="#e7f3ff" divider={canUseRoot}
      onPress={() => show('wifi')} />
    {canUseRoot && <SettingsRow label={t('client.wifiDebug.root')} icon="key-outline"
      value={mode === 'root' ? t('client.settings.on') : t('client.settings.off')}
      color={color(settingsColors.orange, 'warning')} background="#fff6e6"
      onPress={() => show('root')} />}
  </View>;
}
