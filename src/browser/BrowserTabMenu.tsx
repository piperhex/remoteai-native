import { useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { marketText, type MarketText } from '../../vendor/shared/provider-market/i18n';
import { useLanguage } from '../i18n';
import { useThemeColor } from '../theme/store';
import { useMappingBrowserStyles } from '../chat/portMapping/mappingBrowserStyles';

const TAB_MODE_MENU_WIDTH = 168;

interface MenuAction { label: string; shortcut?: string; icon: keyof typeof Ionicons.glyphMap; run?: () => void }

export function newTabActions(text: MarketText, add: (incognito: boolean) => void): MenuAction[] {
  return [
    { label: text('market.browserNewRegularTab'), icon: 'add-outline', run: () => add(false) },
    { label: text('market.browserNewIncognitoTab'), icon: 'glasses-outline', run: () => add(true) },
  ];
}

export function BrowserTabMenu({ top, anchor, anchorButton, dismiss, actions }: {
  anchorButton?: View | null;
  top: number; anchor?: { x: number; y: number }; dismiss: () => void; actions: MenuAction[];
}) {
  const styles = useMappingBrowserStyles();
  const color = useThemeColor();
  const text = marketText(useLanguage());
  const { fontScale } = useWindowDimensions();
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [menu, setMenu] = useState({ width: 0, height: 0 });
  const container = useRef<View>(null);
  const [button, setButton] = useState<{ x: number; y: number }>();
  const alignButton = () => anchorButton?.measureInWindow((x, y, width, height) => {
    container.current?.measureInWindow((left, top) => setButton({ x: x + width - left, y: y + height - top }));
  });
  const point = button ? { x: button.x - menu.width, y: button.y } : anchor;
  const position = point && area.width && menu.width ? {
    top: Math.max(0, Math.min(point.y, area.height - menu.height - 8)),
    left: Math.max(8, Math.min(point.x, area.width - menu.width - 8)), right: undefined,
  } : { top };
  const maxWidth = area.width ? Math.min(400, area.width - 24) : 400;
  const buttonMenuStyle = anchorButton && {
    width: Math.min(maxWidth, TAB_MODE_MENU_WIDTH * Math.max(1, fontScale)),
    opacity: button && menu.width ? 1 : 0,
  };
  return <View ref={container} collapsable={false} style={StyleSheet.absoluteFill} accessibilityViewIsModal
    onLayout={event => { setArea(event.nativeEvent.layout); alignButton(); }}>
    <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={dismiss} />
    <View accessibilityRole="menu" accessibilityLabel={text(anchor ? 'market.browserTabActions' : 'market.moreActions')}
      onLayout={event => setMenu(event.nativeEvent.layout)}
      style={[styles.menu, position, { maxWidth }, buttonMenuStyle]}>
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
