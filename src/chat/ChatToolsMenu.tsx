import { useRef } from 'react';
import { ActivityIndicator, Image, Keyboard, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { useThemeColor } from '../theme/store';
import { t, useLanguage } from '../i18n';
import { ChatToolsPopover } from './ChatToolsPopover';
import { palette, useStyles } from './styles';

const remoteDesktopMenuIcon = require('../../assets/remote-desktop-menu.png');

interface Props {
  visible: boolean; changeMenu: (open: boolean) => void; preparingFiles: boolean; connected: boolean; cwd: string;
  opened: Record<'desktop' | 'terminal' | 'git' | 'files', boolean>;
  openMappings: () => void; openDesktop: () => void; openTerminal: () => void;
  openGit: () => void; openFiles: () => void;
  openSideChat?: () => void;
}

export function ChatToolsMenu(props: Props) {
  useLanguage();
  const styles = useStyles();
  const menuStyles = useMenuStyles();
  const color = useThemeColor();
  const anchor = useRef<View>(null);
  const items: { id: keyof Props['opened'] | 'mappings' | 'sideChat';
    icon: keyof typeof Ionicons.glyphMap | 'remote-desktop';
    label: string; open: () => void; disabled?: boolean }[] = [
    { id: 'mappings', icon: 'swap-horizontal-outline', label: t('client.portForwarding.portMapping'),
      open: props.openMappings },
    { id: 'desktop', icon: 'remote-desktop', label: t('client.remoteDesktop.remoteDesktop'),
      open: props.openDesktop, disabled: !props.connected && !props.opened.desktop },
    { id: 'terminal', icon: 'terminal-outline', label: t('client.projectBrowser.terminal'),
      open: props.openTerminal, disabled: !props.connected && !props.opened.terminal },
    { id: 'git', icon: 'git-branch-outline', label: 'Git', open: props.openGit },
    { id: 'files', icon: 'folder-open-outline', label: t('client.projectBrowser.browseFiles'),
      open: props.openFiles, disabled: (!props.connected || !props.cwd) && !props.opened.files },
  ];
  if (props.openSideChat) items.unshift({ id: 'sideChat', icon: 'chatbubble-ellipses-outline',
    label: t('client.sideChat.title'), open: props.openSideChat, disabled: !props.connected });
  return <>
    <Pressable ref={anchor} collapsable={false} accessibilityRole="button" accessibilityLabel={t('client.git.openTools')}
      accessibilityState={{ expanded: props.visible }} style={styles.back}
      onPress={() => { Keyboard.dismiss(); props.changeMenu(!props.visible); }}>
      <View style={menuStyles.grid} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={menuStyles.tile} />
        <View style={[menuStyles.tile, menuStyles.diamond]} />
        <View style={menuStyles.tile} />
        <View style={menuStyles.tile} />
      </View>
    </Pressable>
    {props.visible && <ChatToolsPopover anchor={anchor} close={() => props.changeMenu(false)}>
      {items.map(item => {
        const opened = item.id !== 'mappings' && item.id !== 'sideChat' && props.opened[item.id];
        const busy = item.id === 'files' && props.preparingFiles;
        const tintColor = opened ? color(palette.green, 'accent') : color(palette.ink, 'ink');
        return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.label}
          disabled={item.disabled || busy} accessibilityState={{ disabled: item.disabled || busy, busy, selected: opened }}
          style={({ pressed }) => [menuStyles.item, pressed && menuStyles.pressed, item.disabled && styles.disabled]}
          onPress={() => { if (item.id !== 'files') props.changeMenu(false); item.open(); }}>
          {busy && <ActivityIndicator style={menuStyles.icon} size="small" color={color(palette.green, 'accent')} />}
          {!busy && (item.icon === 'remote-desktop'
            ? <Image source={remoteDesktopMenuIcon} accessible={false} style={[menuStyles.icon, { tintColor }]} />
            : <Ionicons name={item.icon} size={20} color={tintColor} />)}
          <Text style={menuStyles.label}>{item.label}</Text>
        </Pressable>;
      })}
    </ChatToolsPopover>}
  </>;
}

const useMenuStyles = createThemedStyles(color => ({
  grid: { width: 24, height: 24, padding: 1, gap: 2, flexDirection: 'row', flexWrap: 'wrap', direction: 'ltr' },
  tile: { width: 10, height: 10, borderRadius: 3.5, borderWidth: 2, borderColor: color(palette.ink, 'ink') },
  diamond: { transform: [{ rotate: '45deg' }] },
  icon: { width: 20, height: 20 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, borderRadius: 8, padding: 12 },
  pressed: { backgroundColor: color('#eef4f1', 'canvas') },
  label: { color: color(palette.ink, 'ink'), ...textMetrics(14, 20), flexShrink: 1 },
}));
