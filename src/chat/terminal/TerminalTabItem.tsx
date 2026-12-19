import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View, type LayoutChangeEvent } from 'react-native';
import { t } from '../../i18n';
import { useThemeColor, useThemeMode } from '../../theme/store';
import { useTerminalStyles } from './styles';
import { terminalTheme } from '../../../vendor/shared/terminal/theme';
import { SshIcon } from '../../ssh/SshIcon';

export function TerminalTabItem({ label, index, selected, ssh, exited, choose, close, maxWidth, onLayout, menu }: {
  label: string; index: number; selected: boolean; ssh?: boolean; exited?: boolean; choose: () => void; close: () => void;
  maxWidth?: number; onLayout?: (event: LayoutChangeEvent) => void; menu?: boolean;
}) {
  const styles = useTerminalStyles(); const color = useThemeColor();
  const colors = terminalTheme(useThemeMode() === 'dark');
  const iconColor = exited ? colors.brightBlack : colors.green;
  return <View onLayout={onLayout} style={[styles.tab, selected && styles.selected, { maxWidth }]}>
    <Pressable accessibilityRole={menu ? 'button' : 'tab'} accessibilityLabel={label}
      accessibilityState={{ selected }} style={styles.tabSelect} onPress={choose}>
      {ssh ? <SshIcon size={15} color={iconColor} />
        : <Ionicons name="terminal-outline" size={15} color={iconColor} accessible={false} />}
      <Text style={styles.tabLabel} numberOfLines={menu ? undefined : 1}>{label}</Text>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={t('client.terminal.closeTab', { number: index + 1 })}
      style={styles.tabClose} onPress={close}>
      <Ionicons name="close-outline" size={18} color={color('#718078', 'muted')} />
    </Pressable>
  </View>;
}
