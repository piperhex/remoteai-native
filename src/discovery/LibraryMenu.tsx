import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { LibraryList } from '../../vendor/shared/library/actions';
import type { TreeItem } from '../../vendor/shared/library/tree';
import type { MenuPoint } from '../components/ContextPressable';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { useTreeStyles } from './treeStyles';

export type LibraryAnchor = MenuPoint & TreeItem & { title: string };

const icons = {
  create: 'file-plus', folder: 'folder-plus', rename: 'edit-2', import: 'upload',
  export: 'download', archive: 'archive', delete: 'trash-2', duplicate: 'copy', clear: 'x-circle',
} as const;

export function LibraryMenu({ anchor, view, close }: { anchor: LibraryAnchor; view: LibraryList; close(): void }) {
  const styles = useTreeStyles();
  const container = useRef<View>(null);
  const [area, setArea] = useState({ x: 0, y: 0, width: 0, height: 0 });
  const [menu, setMenu] = useState({ width: 0, height: 0 });
  const position = {
    opacity: area.width && menu.width ? 1 : 0,
    maxHeight: area.height ? area.height - 16 : undefined,
    top: Math.max(8, Math.min(anchor.y - area.y, area.height - menu.height - 8)),
    left: Math.max(8, Math.min(anchor.x - area.x, area.width - menu.width - 8)),
  };
  const item = view.tree.entries.find(row => row.id === anchor.id && row.kind === anchor.kind);
  const actions = item ? view.actions(item) : [];
  return <View ref={container} style={StyleSheet.absoluteFill} accessibilityViewIsModal collapsable={false}
    onLayout={() => container.current?.measure((_, __, width, height, x, y) => setArea({ x, y, width, height }))}>
    <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
    <View style={[styles.menu, { padding: 0 }, position]} accessibilityRole="menu" accessibilityLabel={anchor.title}
      onLayout={event => setMenu(event.nativeEvent.layout)}>
      <IndicatorScrollView label={anchor.title} thumbColor={styles.status.color}>
        {actions.map(({ key, label, run, disabled }) => {
          const busy = view.busy || disabled;
          const color = key === 'delete' ? styles.danger.color : styles.menuText.color;
          return <Pressable key={key} accessibilityRole="menuitem" accessibilityLabel={label}
            disabled={busy} onPress={() => { close(); void run(); }}
            style={({ pressed }) => [styles.menuItem, { marginHorizontal: 4 }, (pressed || busy) && styles.pressed]}>
            <Feather name={icons[key]} size={18} color={color} />
            <Text style={[styles.menuText, { color }]}>{label}</Text>
          </Pressable>;
        })}
      </IndicatorScrollView>
    </View>
  </View>;
}
