import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { maxNameLength, workbookName, type WorkbookInfo } from '../../vendor/shared/workbooks/model';
import type { WorkbookView } from '../../vendor/shared/workbooks/useWorkbooks';
import type { MenuPoint } from '../components/ContextPressable';
import { t } from '../i18n';
import { useNotesStyles } from '../notes/notesStyles';
import { useThemeColor } from '../theme/store';

export type Anchor = MenuPoint & { info: WorkbookInfo };

export function WorkbookMenu({ anchor, view, close }: { anchor: Anchor; view: WorkbookView; close(): void }) {
  const styles = useNotesStyles();
  const container = useRef<View>(null);
  const [area, setArea] = useState({ x: 0, y: 0, width: 0, height: 0 });
  const [menu, setMenu] = useState({ width: 0, height: 0 });
  const position = {
    opacity: area.width && menu.width ? 1 : 0,
    top: Math.max(8, Math.min(anchor.y - area.y, area.height - menu.height - 8)),
    left: Math.max(8, Math.min(anchor.x - area.x, area.width - menu.width - 8)),
  };
  const actions = [
    { icon: 'edit-2', key: 'rename', label: t('client.workbooks.rename') },
    { icon: 'upload', key: 'import', label: t('client.workbooks.import') },
    { icon: 'download', key: 'export', label: t('client.workbooks.export') },
    { icon: 'trash-2', key: 'delete', label: t('client.workbooks.delete') },
  ] as const;
  return <View ref={container} style={StyleSheet.absoluteFill} accessibilityViewIsModal collapsable={false}
    onLayout={() => container.current?.measureInWindow((x, y, width, height) => setArea({ x, y, width, height }))}>
    <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
    <View style={[styles.menu, position]} accessibilityRole="menu" accessibilityLabel={anchor.info.name}
      onLayout={event => setMenu(event.nativeEvent.layout)}>
      {actions.map(action => <Pressable key={action.key} accessibilityRole="menuitem" accessibilityLabel={action.label}
        disabled={view.library.locked} onPress={() => { close(); view.run(action.key, anchor.info); }}
        style={({ pressed }) => [styles.menuItem, pressed && styles.pressed]}>
        <Feather name={action.icon} size={18} color={styles.menuText.color} />
        <Text style={styles.menuText}>{action.label}</Text>
      </Pressable>)}
    </View>
  </View>;
}

export function WorkbookDialog({ view }: { view: WorkbookView }) {
  const styles = useNotesStyles();
  const color = useThemeColor();
  const field = useRef<TextInput>(null);
  const { dialog, name, cancel, confirm } = view;
  if (!dialog || !view.active) return null;
  const deleting = dialog.type === 'delete';
  const disabled = !deleting && !workbookName(name);
  return <Modal transparent animationType="fade" onRequestClose={cancel} onShow={() => field.current?.focus()}>
    <KeyboardAvoidingView style={layout.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={cancel} />
      <View style={[layout.dialog, { backgroundColor: color('#fff', 'surface') }]}>
        <Text accessibilityRole="header" style={styles.rowTitle}>
          {t(deleting ? 'client.workbooks.delete' : 'client.workbooks.rename')}
        </Text>
        {deleting ? <Text style={styles.menuText}>
          {t('client.workbooks.confirmDelete', { name: dialog.info.name })}
        </Text> : <TextInput ref={field} selectTextOnFocus maxLength={maxNameLength} value={name}
            onChangeText={view.setName}
            accessibilityLabel={t('client.workbooks.name')} returnKeyType="done"
            style={[styles.input, layout.input, { borderColor: styles.link.color }]}
            onSubmitEditing={() => { if (!disabled) confirm(); }} />}
        <View style={layout.actions}>
          <Pressable accessibilityRole="button" style={styles.action} onPress={cancel}>
            <Text style={styles.menuText}>{t('client.workbooks.cancel')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={disabled} onPress={confirm}
            style={[styles.action, disabled && styles.pressed]}>
            <Text style={[styles.link, deleting && layout.danger]}>
              {t(deleting ? 'client.workbooks.delete' : 'client.workbooks.save')}
            </Text>
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

const layout = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0006', justifyContent: 'center', alignItems: 'center' },
  dialog: { width: '90%', maxWidth: 380, padding: 20, borderRadius: 14, gap: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 20 },
  input: { flex: 0, borderBottomWidth: 1 },
  danger: { color: '#df4940' },
});
