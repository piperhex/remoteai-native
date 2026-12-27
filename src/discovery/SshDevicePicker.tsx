import { ActivityIndicator, Keyboard, Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { computerDetails, type ChatComputer } from '../../vendor/shared/remote-chat/devices';
import type { SshDevicePickerState } from '../../vendor/shared/terminal/useSshDiscovery';
import { sshLabel } from '../../vendor/shared/terminal/sshProfiles';
import { palette } from '../chat/styles';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { displayError, t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';

const INSET = 16;

export function SshDevicePicker({ picker }: { picker: SshDevicePickerState }) {
  useLanguage();
  const styles = useStyles();
  const { profile, close, query, search, refresh, matches, pending } = picker;
  const title = t('client.wifiDebug.choose');
  const searchLabel = t('client.workspaceSettings.searchComputers');
  const error = picker.error || refresh.error;
  return <BottomSheet visible fullWidthContent horizontalPadding={INSET} maxWidth={400}
    title={title} subtitle={profile.name || sshLabel(profile)} onClose={close}>
    <View style={styles.search}>
      <Ionicons name="search-outline" size={18} color={styles.detail.color} />
      <TextInput value={query} onChangeText={search} accessibilityLabel={searchLabel} placeholder={searchLabel}
        autoCapitalize="none" autoCorrect={false} placeholderTextColor={styles.detail.color} style={styles.input} />
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.app.refreshDeviceList')}
        accessibilityState={{ busy: refresh.loading }} disabled={refresh.loading} onPress={refresh.refresh}
        style={({ pressed }) => [styles.refresh, pressed && styles.pressed]}>
        {refresh.loading ? <ActivityIndicator color={styles.online.color} />
          : <Ionicons name="refresh-outline" size={20} color={styles.online.color} />}
      </Pressable>
    </View>
    <IndicatorScrollView label={title} thumbColor={styles.detail.color}>
      <View style={styles.list}>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{displayError(error)}</Text>}
        {pending && <View style={styles.progress} accessibilityLiveRegion="polite">
          <ActivityIndicator color={styles.online.color} />
          <Text style={styles.detail}>{t('client.workspaceActions.connectingToTheComputer')}</Text>
        </View>}
        {matches.map(device => <DeviceRow key={device.deviceId} device={device} picker={picker} />)}
        {!matches.length && <Text style={styles.detail}>
          {t(query.trim() ? 'client.workspaceSettings.noMatchingComputers'
            : 'client.app.signInWithTheSameAccountOnYourComputerTo')}
        </Text>}
      </View>
    </IndicatorScrollView>
  </BottomSheet>;
}

function DeviceRow({ device, picker }: { device: ChatComputer; picker: SshDevicePickerState }) {
  const styles = useStyles();
  const local = device.deviceId === picker.localId;
  const selected = device.deviceId === picker.pending?.deviceId;
  const disabled = !device.online || selected;
  const details = computerDetails(device);
  const presence = device.online ? 'client.chat.online' : 'client.chat.offline';
  const status = t(local ? 'client.runtimeErrors.direct' : presence);
  const tone = device.online ? styles.online : styles.error;
  return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled, busy: selected }}
    accessibilityLabel={[device.name, details, status].filter(Boolean).join(' · ')}
    onPress={() => { Keyboard.dismiss(); picker.select(device); }}
    style={({ pressed }) => [styles.row, (pressed || selected) && styles.pressed]}>
    <Ionicons name={local ? 'phone-portrait-outline' : 'desktop-outline'} size={20}
      color={device.online ? styles.online.color : styles.detail.color} />
    <View style={styles.identity}>
      <Text style={styles.name}>{device.name}</Text>
      {!!details && <Text style={styles.detail}>{details}</Text>}
    </View>
    {!local && <View style={[styles.dot, { backgroundColor: tone.color }]} />}
    <Text style={[styles.status, tone]}>{status}</Text>
  </Pressable>;
}

const useStyles = createThemedStyles(color => ({
  search: { marginHorizontal: INSET, marginBottom: 8, paddingLeft: 12, borderRadius: 12,
    backgroundColor: color('#f4f4f4', 'canvas'), flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { ...textMetrics(15, 22), flex: 1, minWidth: 0, minHeight: 44, color: color(palette.ink, 'ink') },
  refresh: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  list: { paddingHorizontal: INSET, paddingBottom: 12, gap: 8 },
  row: { minHeight: 56, borderRadius: 12, borderWidth: 1, borderColor: color(palette.border, 'border'),
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 12 },
  pressed: { backgroundColor: color(palette.pale, 'accentSoft') },
  identity: { flex: 1, minWidth: 0, marginLeft: 4 },
  name: { ...textMetrics(16, 22), color: color(palette.ink, 'ink'), fontWeight: '700' },
  detail: { ...textMetrics(13, 18), flexShrink: 1, color: color(palette.muted, 'muted') },
  status: { ...textMetrics(13, 18), fontWeight: '600', maxWidth: '35%' },
  online: { color: color(palette.green, 'accent') },
  error: { ...textMetrics(13, 18), color: color(palette.danger, 'danger') },
  dot: { width: 6, height: 6, borderRadius: 3 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 8 },
}));
