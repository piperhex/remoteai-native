import { Ionicons } from '@expo/vector-icons';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View,
  type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { useMailStyles } from './styles';

export type MailIconName = ComponentProps<typeof Ionicons>['name'];
type Action = { label: string; action: () => void; disabled?: boolean };

export function MailIcon({ icon, label, action, disabled, loading, accent }: Action & {
  icon: MailIconName; loading?: boolean; accent?: boolean;
}) {
  const styles = useMailStyles();
  const inactive = disabled || loading;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={inactive}
    accessibilityState={{ disabled: !!inactive, busy: loading }} onPress={action}
    style={({ pressed }) => [styles.iconButton, disabled && !loading && styles.disabled, pressed && styles.pressed]}>
    {loading ? <ActivityIndicator accessible={false} size="small" color={styles.accent.color} />
      : <Ionicons name={icon} color={accent ? styles.accent.color : styles.name.color} size={21} />}
  </Pressable>;
}

export function MailButton({ label, icon, action, disabled, quiet, style }: Action & {
  icon?: MailIconName; quiet?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const styles = useMailStyles();
  const textColor = quiet ? styles.accent.color : styles.buttonText.color;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    accessibilityState={{ disabled: !!disabled }} onPress={action}
    style={({ pressed }) => [styles.button, quiet && styles.quietButton, style,
      disabled && styles.disabled, pressed && styles.pressed]}>
    {icon && <Ionicons name={icon} size={18} color={textColor} />}
    <Text style={[styles.buttonText, quiet && styles.quietText]}>{label}</Text>
  </Pressable>;
}

export function MailField({ label, ...input }: TextInputProps & { label: string }) {
  const styles = useMailStyles();
  const [focused, focus] = useState(false);
  return <View style={styles.field}><Text style={styles.label}>{label}</Text>
    <TextInput {...input} accessibilityLabel={label} autoCapitalize={input.autoCapitalize ?? 'none'}
      onFocus={() => focus(true)} onBlur={() => focus(false)} style={[styles.input, focused && styles.focused]} />
  </View>;
}

export function MailScroll({ label, children }: { label: string; children: ReactNode }) {
  const styles = useMailStyles();
  return <IndicatorScrollView label={label} thumbColor={styles.thumb.color}>{children}</IndicatorScrollView>;
}
