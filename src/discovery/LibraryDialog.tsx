import { useRef } from 'react';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions,
  View,
} from 'react-native';
import type { LibraryDialogModel } from '../../vendor/shared/library/actions';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { t } from '../i18n';
import { useTreeStyles } from './treeStyles';

type DialogProps = { dialog: LibraryDialogModel };

function Destinations({ dialog }: DialogProps) {
  const styles = useTreeStyles();
  const { height } = useWindowDimensions();
  return <View style={{ flexShrink: 1, maxHeight: height * .4 }}>
    <IndicatorScrollView label={dialog.label} thumbColor={styles.status.color}>
      <Text style={[styles.dialogTarget, layout.inset]}>{dialog.title}</Text>
      {dialog.choices?.map(({ id, title, depth }) => {
        const selected = id === dialog.value;
        const color = selected ? styles.link.color : styles.menuText.color;
        return <Pressable key={id} accessibilityRole="button" accessibilityLabel={title}
          accessibilityState={{ selected }} onPress={() => dialog.change(id)}
          style={({ pressed }) => [styles.menuItem, layout.choice, (pressed || selected) && styles.add,
            { paddingStart: 12 + Math.min(16 * depth, 90) }]}>
          {id ? <Feather name="folder" size={16} color={color} />
            : <MaterialCommunityIcons name="folder-home-outline" size={16} color={color} />}
          <Text style={[styles.menuText, { color }]}>{title}</Text>
        </Pressable>;
      })}
    </IndicatorScrollView>
  </View>;
}

export function LibraryDialog({ dialog }: DialogProps) {
  const styles = useTreeStyles();
  const field = useRef<TextInput>(null);
  const { heading, deleting, cancel, confirm, disabled, busy, error } = dialog;
  const { label, choices } = dialog;
  const focusTitle = () => requestAnimationFrame(() => {
    // Select once, after the dialog window has focus. Android can relayout the field when the keyboard opens.
    field.current?.focus();
    field.current?.setSelection(0, dialog.value.length);
  });
  return <Modal transparent animationType="fade" onRequestClose={cancel}
    onShow={deleting || choices ? undefined : focusTitle}>
    <KeyboardAvoidingView style={layout.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={cancel} />
      <View style={styles.dialog} accessibilityViewIsModal>
        <Text accessibilityRole="header" style={[styles.rowTitle, layout.inset]}>{heading}</Text>
        {choices ? <Destinations dialog={dialog} /> : deleting ? (
          <IndicatorScrollView label={heading} thumbColor={styles.status.color}>
            <View style={layout.inset}>
              {!!dialog.title && <Text style={styles.dialogTarget}>{dialog.title}</Text>}
              <Text style={styles.menuText}>{dialog.message}</Text>
            </View>
          </IndicatorScrollView>
        ) : <View style={layout.inset}>
          <TextInput ref={field} editable={!busy} value={dialog.value} onChangeText={dialog.change}
            accessibilityLabel={label} placeholder={label} placeholderTextColor={styles.status.color}
            returnKeyType="done" style={[styles.input, styles.dialogInput]} onSubmitEditing={() => void confirm()} />
        </View>}
        {error && <Text accessibilityLiveRegion="polite" style={[styles.menuText, layout.inset, styles.danger]}>
          {error}
        </Text>}
        <View style={[layout.actions, layout.inset]}>
          <Pressable accessibilityRole="button" style={styles.action} disabled={busy} onPress={cancel}>
            <Text style={styles.menuText}>{t('client.notes.cancel')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={dialog.submit} disabled={disabled}
            accessibilityState={{ disabled, busy }} style={[styles.action, disabled && styles.pressed]}
            onPress={confirm}>
            {busy ? <ActivityIndicator color={styles.link.color} />
              : <Text style={[styles.link, deleting && styles.danger]}>{dialog.submit}</Text>}
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

const layout = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0006', justifyContent: 'center', alignItems: 'center' },
  inset: { paddingHorizontal: 20 },
  choice: { marginHorizontal: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 20 },
});
