import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { MenuPoint } from '../components/ContextPressable';
import { t } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { palette } from './styles';

const CONNECTED = '#18b967';
const DISCONNECTED = '#e5484d';
const MENU_INSET = 8;

export function DeviceLinkIcon({ connected, phone, online }: {
  connected: boolean; phone: boolean; online: boolean;
}) {
  const styles = useStyles();
  return <View style={styles.icon} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
    <Feather name={phone ? 'smartphone' : 'monitor'} size={24} color={online ? CONNECTED : styles.muted.color} />
    <View style={[styles.badge, { backgroundColor: connected ? CONNECTED : DISCONNECTED }]}>
      <MaterialCommunityIcons name={connected ? 'link-variant' : 'link-variant-off'} size={12} color="#fff" />
    </View>
  </View>;
}

export function DeviceDisconnectMenu({ point, name, close, disconnect }: {
  point: MenuPoint; name: string; close: () => void; disconnect: () => void;
}) {
  const styles = useStyles();
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const position = {
    opacity: area.width && size.width ? 1 : 0,
    top: Math.max(MENU_INSET, Math.min(point.y, area.height - size.height - MENU_INSET)),
    left: Math.max(MENU_INSET, Math.min(point.x, area.width - size.width - MENU_INSET)),
    maxWidth: area.width ? Math.min(400, Math.max(0, area.width - MENU_INSET * 2)) : undefined,
  };
  const label = t('client.wifiDebug.disconnect');
  return <View style={StyleSheet.absoluteFill} accessibilityViewIsModal
    onLayout={event => setArea(event.nativeEvent.layout)}>
    <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
    <View accessibilityRole="menu" accessibilityLabel={name} style={[styles.menu, position]}
      onLayout={event => setSize(event.nativeEvent.layout)}>
      <Pressable accessibilityRole="menuitem" accessibilityLabel={label} onPress={() => { close(); disconnect(); }}
        style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
        <MaterialCommunityIcons name="link-variant-off" size={18} color={styles.label.color} />
        <Text style={styles.label}>{label}</Text>
      </Pressable>
    </View>
  </View>;
}

const useStyles = createThemedStyles(color => ({
  icon: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  muted: { color: color(palette.muted, 'muted') },
  badge: { position: 'absolute', right: -2, bottom: -2, borderRadius: 8, width: 16, height: 16,
    borderColor: color('#fff', 'surface'), borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  menu: { position: 'absolute', borderRadius: 10, padding: 4, backgroundColor: color('#fff', 'surface'),
    borderColor: color(palette.border, 'border'), borderWidth: 1, elevation: 8,
    shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  action: { flexDirection: 'row', minHeight: 44, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 7,
    alignItems: 'center', gap: 8 },
  pressed: { backgroundColor: color(palette.pale, 'accentSoft') },
  label: { ...textMetrics(14, 21), color: color(palette.ink, 'ink'), flexShrink: 1 },
}));
