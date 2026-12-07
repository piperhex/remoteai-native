import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { marketText } from '../../vendor/shared/provider-market/i18n';
import { useLanguage } from '../i18n';
import { useThemeColor } from '../theme/store';
import { useMappingBrowserStyles } from '../chat/portMapping/mappingBrowserStyles';

interface MenuAction { label: string; shortcut?: string; icon: keyof typeof Ionicons.glyphMap; run?: () => void }

export function BrowserTabMenu({ top, anchor, dismiss, actions }: {
  top: number; anchor?: { x: number; y: number }; dismiss: () => void; actions: MenuAction[];
}) {
  const styles = useMappingBrowserStyles();
  const color = useThemeColor();
  const text = marketText(useLanguage());
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [menu, setMenu] = useState({ width: 0, height: 0 });
  const position = anchor && area.width && menu.width ? {
    top: Math.max(0, Math.min(anchor.y, area.height - menu.height - 8)),
    left: Math.max(8, Math.min(anchor.x, area.width - menu.width - 8)), right: undefined,
  } : { top };
  return <View style={StyleSheet.absoluteFill} accessibilityViewIsModal
    onLayout={event => setArea(event.nativeEvent.layout)}>
    <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={dismiss} />
    <View accessibilityRole="menu" accessibilityLabel={text(anchor ? 'market.browserTabActions' : 'market.moreActions')}
      onLayout={event => setMenu(event.nativeEvent.layout)}
      style={[styles.menu, position, { maxWidth: area.width ? Math.min(400, area.width - 24) : 400 }]}>
      {actions.map(({ label, shortcut, icon, run }) => <Pressable key={label} accessibilityRole="menuitem"
        accessibilityLabel={label} disabled={!run} accessibilityState={{ disabled: !run }}
        onPress={() => { dismiss(); run?.(); }}
        style={({ pressed }) => [styles.menuItem, !run && styles.disabled, pressed && styles.pressed]}>
        <Ionicons name={icon} size={21} color={color('#17211b', 'ink')} />
        <Text style={styles.menuText}>{label}</Text>
        {shortcut && <Text style={[styles.menuText, { marginLeft: 'auto', color: color('#718078', 'muted') }]}>{shortcut}</Text>}
      </Pressable>)}
    </View>
  </View>;
}
