import { Ionicons } from '@expo/vector-icons';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';
import { BottomSheet } from '../components/BottomSheet';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { useMailStyles } from './styles';

type Icon = ComponentProps<typeof Ionicons>['name'];
type Action = { label: string; action: () => void; disabled?: boolean };

export function MailIcon({ icon, label, action, disabled }: Action & { icon: Icon }) {
  const styles = useMailStyles();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    accessibilityState={{ disabled: !!disabled }} onPress={action}
    style={({ pressed }) => [styles.iconButton, disabled && styles.disabled, pressed && styles.pressed]}>
    <Ionicons name={icon} color={styles.accent.color} size={23} />
  </Pressable>;
}

export function MailButton({ label, action, disabled }: Action) {
  const styles = useMailStyles();
  return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled: !!disabled }}
    onPress={action} style={({ pressed }) => [styles.button, disabled && styles.disabled, pressed && styles.pressed]}>
    <Text style={styles.buttonText}>{label}</Text>
  </Pressable>;
}

export function MailField({ label, ...input }: TextInputProps & { label: string }) {
  const styles = useMailStyles();
  return <View style={styles.field}><Text style={styles.label}>{label}</Text>
    <TextInput {...input} accessibilityLabel={label} autoCapitalize={input.autoCapitalize ?? 'none'}
      style={[styles.input, input.multiline && styles.messageInput]} />
  </View>;
}

export function MailScroll({ label, children }: { label: string; children: ReactNode }) {
  const styles = useMailStyles();
  return <IndicatorScrollView label={label} thumbColor={styles.thumb.color}>{children}</IndicatorScrollView>;
}

export function MailChoice<T extends string>({ label, items, value, change, disabled }: {
  label: string; items: { id: T; name: string }[]; value?: T; change: (id: T) => void; disabled?: boolean;
}) {
  const styles = useMailStyles();
  const [open, setOpen] = useState(false);
  const name = items.find(item => item.id === value)?.name ?? label;
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={label + ', ' + name} disabled={disabled || !items.length}
      onPress={() => setOpen(true)} style={({ pressed }) => [styles.choice, pressed && styles.pressed]}>
      <Text numberOfLines={2} style={styles.name}>{name}</Text>
      <Ionicons name="chevron-down" size={16} color={styles.thumb.color} />
    </Pressable>
    {open && <BottomSheet visible title={label} onClose={() => setOpen(false)} fullWidthContent>
      <MailScroll label={label}>{items.map(item =>
        <Pressable key={item.id} accessibilityRole="radio" accessibilityState={{ selected: item.id === value }}
          style={({ pressed }) => [styles.option, pressed && styles.pressed]}
          onPress={() => { setOpen(false); change(item.id); }}>
          <Ionicons name={item.id === value ? 'radio-button-on-outline' : 'radio-button-off-outline'}
            size={20} color={styles.accent.color} />
          <Text style={styles.text}>{item.name}</Text>
        </Pressable>)}</MailScroll>
    </BottomSheet>}
  </>;
}
