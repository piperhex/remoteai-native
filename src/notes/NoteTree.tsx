import { useEffect, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { GestureDetector } from 'react-native-gesture-handler';
import { rootFolder } from '../../vendor/shared/notes/tree';
import type { TreeRow } from '../../vendor/shared/notes/treeRows';
import type { NotesView } from '../../vendor/shared/notes/useNotes';
import { ContextPressable } from '../components/ContextPressable';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { LibraryWelcome } from '../discovery/LibraryControls';
import { t } from '../i18n';
import type { NoteAnchor } from './NoteMenu';
import { treeGesture, useTreeDrag } from './useTreeDrag';
import { useNotesStyles } from './notesStyles';

type Menu = { open(anchor: NoteAnchor): void; select(item: TreeRow): void };
type TreeProps = { view: NotesView; menu: Menu; children: ReactNode };
type Drag = ReturnType<typeof useTreeDrag>;

function TreeTools({ view, drag, preview }: Pick<TreeProps, 'view'> & Drag) {
  const styles = useNotesStyles();
  const { tree, library, files } = view;
  const actions = [
    { icon: 'folder-plus', label: t('client.notes.createFolder'), disabled: !library.loaded || files.busy,
      press: () => tree.askFolder('create') },
    { icon: 'chevrons-down', label: t('client.notes.expandAll'), disabled: !tree.canExpand, press: tree.expand },
    { icon: 'chevrons-up', label: t('client.notes.collapseAll'), disabled: !tree.canCollapse, press: tree.collapse },
  ] as const;
  return <View style={styles.treeTools}>
    <View ref={drag.root} collapsable={false} style={[styles.root, !!preview && styles.outline,
      preview?.target === rootFolder && styles.dropTarget]}>
      <MaterialCommunityIcons name="folder-home-outline" size={17} color={styles.status.color} />
      <Text style={styles.rootLabel}>{t('client.notes.root')}</Text>
    </View>
    {actions.map(({ icon, label, disabled, press }) => <Pressable key={icon} accessibilityRole="button"
      accessibilityLabel={label} onPress={press} disabled={disabled} accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.action, (pressed || disabled) && styles.pressed]}>
      <Feather name={icon} size={17} color={styles.status.color} />
    </Pressable>)}
  </View>;
}

function RowContents({ item }: { item: TreeRow }) {
  const styles = useNotesStyles();
  if (item.kind === 'folder') return <>
    <Feather name={item.expanded ? 'chevron-down' : 'chevron-right'} size={15} color={styles.status.color} />
    <Ionicons name={item.expanded ? 'folder-open-outline' : 'folder-outline'} size={18} color={styles.link.color} />
    <Text style={[styles.rowTitle, styles.flexible]} numberOfLines={1}>{item.title}</Text>
    <Text style={styles.status}>{item.count}</Text>
  </>;
  return <>
    <View style={styles.rowIcon}><Ionicons name={item.local ? 'document-text-outline' : 'download-outline'}
      size={19} color={styles.link.color} /></View>
    <View style={styles.flexible}>
      <Text style={styles.rowTitle} numberOfLines={1}>{item.title}</Text>
      <View style={styles.details}>
        <Text style={styles.status}>{item.status}</Text><Text style={styles.status}>{item.date}</Text>
      </View>
    </View>
  </>;
}

type NodeProps = Omit<TreeProps, 'children'> & Drag & { item: TreeRow };

function TreeNode({ item, view, menu, drag, enabled, preview }: NodeProps) {
  const styles = useNotesStyles();
  const folder = item.kind === 'folder';
  const move = view.tree.movable(item);
  const { width } = useWindowDimensions();
  const inset = (folder ? 13 : 18) + Math.min(18 * item.depth, width * .35);
  useEffect(() => () => { drag.rows.delete(item.id); }, [drag, item.id]);
  return <View onLayout={event => drag.rows.set(item.id, event.nativeEvent.layout)}
    style={[styles.node, preview?.item.id === item.id && styles.pressed, preview?.target === item.id && styles.add]}>
    <ContextPressable title={item.title} expanded={folder ? item.expanded : undefined}
      select={() => menu.select(item)}
      openMenu={point => menu.open({ ...point, id: item.id, title: item.title, kind: item.kind })}
      style={({ pressed }) => [styles.row, styles.flexible, folder && styles.folderRow, pressed && styles.pressed,
        { paddingStart: inset, paddingEnd: move ? 2 : 18 }]}>
      <RowContents item={item} />
    </ContextPressable>
    {move && <GestureDetector gesture={treeGesture(drag, item, enabled)}>
      <Pressable accessibilityRole="button" accessibilityLabel={view.tree.moveLabel(item)}
        style={styles.grip} disabled={!enabled} onPress={() => view.tree.askMove(item)}>
        <MaterialCommunityIcons name="drag-vertical" size={19} color={styles.status.color} />
      </Pressable>
    </GestureDetector>}
    {preview?.target === item.id && <View style={styles.highlight} pointerEvents="none" />}
  </View>;
}

function Preview({ view, drag, preview }: Pick<TreeProps, 'view'> & Drag) {
  const styles = useNotesStyles();
  if (!preview) return null;
  const { target, item } = preview;
  const title = target === rootFolder ? t('client.notes.root')
    : target && view.library.folders.index.folders.get(target)?.title;
  const transform = [{ translateY: drag.translateY }];
  return <Animated.View pointerEvents="none" style={[styles.dragBubble, { transform }]}>
    <Feather name={item.kind === 'folder' ? 'folder' : 'file-text'} color={styles.link.color} size={16} />
    <Text style={styles.menuText} numberOfLines={1}>{item.title}</Text>
    {!!title && <>
      <Feather name="arrow-right" color={styles.link.color} size={14} />
      <Text style={styles.menuText} numberOfLines={1}>{title}</Text>
    </>}
  </Animated.View>;
}

export function NoteTree({ view, menu, children }: TreeProps) {
  const { entries, library } = view;
  const styles = useNotesStyles();
  const state = useTreeDrag(view);
  return <>
    <TreeTools view={view} {...state} />
    {children}
    <View ref={state.drag.list} collapsable={false} style={styles.flexible}>
      <IndicatorScrollView fill label={t('client.notes.title')} thumbColor={styles.status.color}
        scrollRef={state.drag.scrollRef} onScroll={state.drag.onScroll}>
        {!library.loaded && !library.storageError && <ActivityIndicator />}
        {library.loaded && !entries.length && (view.search.trim()
          ? <Text style={styles.caption}>{t('client.notes.noResults')}</Text> : <LibraryWelcome icon="create-outline"
            title={t('client.notes.empty')} createLabel={t('client.notes.create')}
            privacy={view.privacy} create={view.create} />)}
        {entries.map(item => <TreeNode key={item.id} view={view} item={item} menu={menu} {...state} />)}
      </IndicatorScrollView>
      <Preview view={view} {...state} />
    </View>
  </>;
}
