import { useLayoutEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRecipientSuggestions, type RecipientSearch } from '../../vendor/shared/mailbox/useRecipientSuggestions';
import { t } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { useMailStyles } from './styles';

export function MailRecipientField({ value, change, disabled, search }: {
  value: string; change: (value: string) => void; disabled: boolean; search?: RecipientSearch;
}) {
  const styles = useMailStyles();
  const field = useFieldStyles();
  const input = useRef<TextInput>(null);
  const caret = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (caret.current !== undefined) input.current?.setSelection(caret.current, caret.current);
    caret.current = undefined;
  });
  const suggestions = useRecipientSuggestions(value, disabled ? undefined : search);
  const label = t('client.mail.to');
  const choose = (email: string) => {
    const next = suggestions.replace(email);
    caret.current = next.cursor;
    change(next.value);
    suggestions.close();
  };
  return <View>
    <View style={field.recipient}><Text style={styles.label}>{label}</Text>
      <TextInput ref={input} accessibilityLabel={label} value={value} onChangeText={text => {
        change(text); suggestions.show();
      }} onSelectionChange={event => suggestions.setCursor(event.nativeEvent.selection.start)}
        onFocus={suggestions.show} onPress={suggestions.show} onBlur={suggestions.close}
        autoCorrect={false} keyboardType="email-address" autoComplete="off" autoCapitalize="none"
        editable={!disabled} style={field.input} />
    </View>
    {!!suggestions.rows.length && <View style={field.options}>{suggestions.rows.map(row =>
      <Pressable key={row.email} accessibilityRole="button" onPress={() => choose(row.email)}
        style={({ pressed }) => [field.option, pressed && styles.pressed]}>
        {!!row.name && <Text style={styles.label} numberOfLines={2}>{row.name}</Text>}
        <Text style={row.name ? styles.muted : styles.text}>{row.email}</Text>
      </Pressable>)}</View>}
  </View>;
}

const useFieldStyles = createThemedStyles(color => {
  const borderColor = color('#dce6e0', 'border');
  return {
    recipient: { flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor, paddingBottom: 5 },
    input: { ...textMetrics(16, 23), minHeight: 46, flex: 1, minWidth: 0, color: color('#192d29', 'ink') },
    options: { width: '100%', maxWidth: 400, borderColor, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8 },
    option: { minHeight: 44, justifyContent: 'center', paddingVertical: 6, paddingHorizontal: 12 },
  };
});
