import { useModelRefresh } from '../../vendor/shared/remote-chat/client/useModelRefresh';
import { ActivityIndicator, Pressable } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { t } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { useThemeColor } from '../theme/store';

export function ModelRefreshButton({ ready, refreshModels }: { ready: boolean; refreshModels: () => Promise<void> }) {
  const styles = useStyles();
  const color = useThemeColor();
  const { refresh, refreshing } = useModelRefresh(ready ? refreshModels : undefined);
  return <Pressable accessibilityRole="button" hitSlop={5} disabled={!ready}
    accessibilityLabel={t(refreshing ? "client.mobile.refreshingModels" : "client.mobile.refreshModels")}
    style={({ pressed }) => [styles.button, (!ready || pressed) && styles.dimmed]}
    accessibilityState={{ disabled: !ready, busy: refreshing }} onPress={() => { void refresh(); }}>
    {refreshing ? <ActivityIndicator size="small" color={color('#147d6b', 'accent')} />
      : <Feather name="refresh-cw" size={18} color={color('#147d6b', 'accent')} accessible={false} />}
  </Pressable>;
}

const useStyles = createThemedStyles((color) => ({
  button: { width: 34, height: 34, flexShrink: 0, borderRadius: 17,
    alignItems: 'center', justifyContent: 'center', backgroundColor: color('#eef3f0', 'canvas') },
  dimmed: { opacity: 0.55 },
}));
