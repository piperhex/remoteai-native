import { useRef } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View }
  from 'react-native';
import type { NotesView } from '../../vendor/shared/notes/useNotes';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { t } from '../i18n';
import { useNotesStyles } from './notesStyles';

export function NoteDialog({ dialog }: { dialog: NonNullable<NotesView['dialog']> }) {
  const styles = useNotesStyles();
  const field = useRef<TextInput>(null);
  const { heading, deleting, cancel, confirm, disabled, busy, error } = dialog;
  const label = t('client.notes.titleHint');
  const focusTitle = () => requestAnimationFrame(() => {
    // Select once, after the dialog window has focus. Android can relayout the field when the keyboard opens.
    field.current?.focus();
    field.current?.setSelection(0, dialog.value.length);
  });
  return <Modal transparent animationType="fade" onRequestClose={cancel} onShow={deleting ? undefined : focusTitle}>
    <KeyboardAvoidingView style={layout.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={cancel} />
      <View style={styles.dialog} accessibilityViewIsModal>
        <Text accessibilityRole="header" style={[styles.rowTitle, layout.inset]}>{heading}</Text>
        {deleting ? <IndicatorScrollView label={heading} thumbColor={styles.status.color}>
          <View style={layout.inset}>
            <Text style={styles.dialogTarget}>{dialog.title}</Text>
            <Text style={styles.menuText}>{dialog.message}</Text>
          </View>
        </IndicatorScrollView> : <View style={layout.inset}>
          <TextInput ref={field} editable={!busy} value={dialog.value} onChangeText={dialog.change}
            accessibilityLabel={label} placeholder={label} placeholderTextColor={styles.status.color}
            returnKeyType="done" style={[styles.input, styles.dialogInput]} onSubmitEditing={() => void confirm()} />
          {error && <Text accessibilityLiveRegion="polite" style={[styles.menuText, styles.danger]}>{error}</Text>}
        </View>}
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
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 20 },
});
