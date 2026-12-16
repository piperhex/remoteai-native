import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { NotesView } from '../../vendor/shared/notes/useNotes';
import type { MenuPoint } from '../components/ContextPressable';
import { t } from '../i18n';
import { useNotesStyles } from './notesStyles';

export type NoteAnchor = MenuPoint & { id: string; title: string };

export function NoteMenu({ anchor, files, close }: {
  anchor: NoteAnchor; files: NotesView['files']; close(): void;
}) {
  const styles = useNotesStyles();
  const container = useRef<View>(null);
  const [area, setArea] = useState({ x: 0, y: 0, width: 0, height: 0 });
  const [menu, setMenu] = useState({ width: 0, height: 0 });
  const position = {
    opacity: area.width && menu.width ? 1 : 0,
    top: Math.max(8, Math.min(anchor.y - area.y, area.height - menu.height - 8)),
    left: Math.max(8, Math.min(anchor.x - area.x, area.width - menu.width - 8)),
  };
  const items = [
    { icon: 'upload', label: t('client.notes.import'), run: files.pick },
    { icon: 'download', label: t('client.notes.export'), run: () => files.exportNote(anchor.id) },
  ] as const;
  return <View ref={container} style={StyleSheet.absoluteFill} accessibilityViewIsModal collapsable={false}
    onLayout={() => container.current?.measureInWindow((x, y, width, height) => setArea({ x, y, width, height }))}>
    <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
    <View style={[styles.menu, position]} accessibilityRole="menu" accessibilityLabel={anchor.title}
      onLayout={event => setMenu(event.nativeEvent.layout)}>
      {items.map(item => <Pressable key={item.icon} accessibilityRole="menuitem" accessibilityLabel={item.label}
        disabled={files.busy} onPress={() => { close(); void item.run(); }}
        style={({ pressed }) => [styles.menuItem, (pressed || files.busy) && styles.pressed]}>
        <Feather name={item.icon} size={18} color={styles.menuText.color} />
        <Text style={styles.menuText}>{item.label}</Text>
      </Pressable>)}
    </View>
  </View>;
}
