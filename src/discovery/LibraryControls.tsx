import { Pressable, Text, View } from 'react-native';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useThemeColor } from '../theme/store';
import { useLibraryStyles } from './libraryStyles';

type IconName = React.ComponentProps<typeof Ionicons>['name'] | 'upload';
type ActionProps = { label: string; icon: IconName; onPress(): void; disabled?: boolean };

export function LibraryAction({ label, icon, onPress, disabled }: ActionProps) {
  const styles = useLibraryStyles();
  const color = useThemeColor();
  const add = icon === 'add';
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled}
    style={({ pressed }) => [styles.action, add && styles.add, (pressed || disabled) && styles.pressed]}>
    {icon === 'upload' || icon === 'download'
      ? <Feather name={icon} size={18} color={color('#181818', 'ink')} />
      : <Ionicons name={icon} size={add ? 22 : 20}
        color={add ? color('#078762', 'accent') : color('#181818', 'ink')} />}
  </Pressable>;
}

export function LibraryWelcome({ icon, title, createLabel, privacy, create, balancePrivacy }: {
  icon: React.ComponentProps<typeof Ionicons>['name']; title: string; createLabel: string; privacy: string; create(): void;
  balancePrivacy?: boolean;
}) {
  const styles = useLibraryStyles();
  const color = useThemeColor();
  return <View style={styles.welcome}>
    <View style={styles.emblem}><Ionicons name={icon} size={36} color={color('#078762', 'accent')} /></View>
    <Text style={styles.emptyTitle}>{title}</Text>
    <Text style={styles.caption} textBreakStrategy={balancePrivacy ? 'balanced' : undefined}>{privacy}</Text>
    <Pressable accessibilityRole="button" onPress={create}
      style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
      <Ionicons name="add" size={17} color={color('#fff', 'canvas')} />
      <Text style={styles.primaryText}>{createLabel}</Text>
    </Pressable>
  </View>;
}
