import { Pressable, Text, View } from 'react-native';
import { computerDetails, onlineComputersFirst } from '../../vendor/shared/remote-chat/devices';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { t, useLanguage } from '../i18n';
import { useThemeColor } from '../theme/store';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import type { RemoteDevice } from '../types';
import { palette } from './styles';

const SHEET_INSET = 16;

export function ChatDevices({ devices, choose, onClose, requireOnline = false }: {
  devices: RemoteDevice[]; choose: (id: string) => void; onClose: () => void; requireOnline?: boolean;
}) {
  useLanguage();
  const styles = useStyles();
  const color = useThemeColor();
  const title = t('client.settings.chooseAComputer');
  return <BottomSheet fullWidthContent hideHeader horizontalPadding={SHEET_INSET} visible title={title}
    onClose={onClose}>
    <IndicatorScrollView label={title} thumbColor={styles.detail.color}>
      <View style={styles.list}>
        {onlineComputersFirst(devices).map(device => {
          const details = computerDetails(device);
          const tone = device.online ? color(palette.green, 'accent') : color(palette.danger, 'danger');
          return <Pressable key={device.deviceId} accessibilityRole="button" disabled={requireOnline && !device.online}
            onPress={() => choose(device.deviceId)}
            style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
            <View style={styles.identity}>
              <Text style={styles.name}>{device.name}</Text>
              {!!details && <Text style={styles.detail}>{details}</Text>}
            </View>
            <View style={styles.status}>
              <View style={[styles.dot, { backgroundColor: tone }]} />
              <Text style={[styles.statusText, { color: tone }]}>
                {t(device.online ? 'client.chat.online' : 'client.chat.offline')}
              </Text>
            </View>
          </Pressable>;
        })}
        {!devices.length && <Text style={styles.detail}>
          {t('client.chat.openRemoteAiOnYourComputerAndSignInWith')}
        </Text>}
      </View>
    </IndicatorScrollView>
  </BottomSheet>;
}

const useStyles = createThemedStyles(color => ({
  list: { width: '100%', maxWidth: 400 + 2 * SHEET_INSET, alignSelf: 'center', gap: 6, paddingHorizontal: SHEET_INSET },
  card: { minHeight: 48, paddingVertical: 6, paddingHorizontal: 12, borderWidth: 1, borderRadius: 12,
    borderColor: color(palette.border, 'border'), flexDirection: 'row', alignItems: 'center', gap: 10 },
  pressed: { backgroundColor: color(palette.pale, 'accentSoft') },
  identity: { flex: 1, minWidth: 0 },
  name: { ...textMetrics(16, 22), color: color(palette.ink, 'ink'), fontWeight: '700' },
  detail: { ...textMetrics(13, 18), color: color(palette.muted, 'muted') },
  status: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  statusText: { ...textMetrics(13, 18), fontWeight: '600' },
  dot: { width: 6, height: 6, borderRadius: 3 },
}));
