import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { GestureDetector } from 'react-native-gesture-handler';
import { rootFolder } from '../../vendor/shared/library/tree';
import type { TreeRow } from '../../vendor/shared/library/treeRows';
import type { LibraryList } from '../../vendor/shared/library/actions';
import { ContextPressable } from '../components/ContextPressable';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { LibraryWelcome } from './LibraryControls';
import { t } from '../i18n';
import type { LibraryAnchor } from './LibraryMenu';
import { treeGesture, useTreeDrag } from './useTreeDrag';
import { useTreeStyles } from './treeStyles';

type Menu = { open(anchor: LibraryAnchor): void; select(item: TreeRow): void };
export type LibraryPreview = (id: string, visible: boolean) => ReactNode;
type TreeProps = { view: LibraryList; menu: Menu; children: ReactNode; thumbnail?: LibraryPreview };
const icons = { notes: 'document-text-outline', workbooks: 'grid-outline', boards: 'easel-outline',
  presentations: 'albums-outline', 'mind-map': 'git-network-outline' } as const;
type Drag = ReturnType<typeof useTreeDrag>;

function TreeTools({ view, drag, preview }: Pick<TreeProps, 'view'> & Drag) {
  const styles = useTreeStyles();
  const { tree, loaded, busy } = view;
  const actions = [
    { icon: 'folder-plus', label: t('client.notes.createFolder'), disabled: !loaded || busy,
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

function RowContents({ item, kind, image }: { item: TreeRow; kind: LibraryList['kind']; image?: ReactNode }) {
  const styles = useTreeStyles();
  if (item.kind === 'folder') return <>
    <Feather name={item.expanded ? 'chevron-down' : 'chevron-right'} size={15} color={styles.status.color} />
    <Ionicons name={item.expanded ? 'folder-open-outline' : 'folder-outline'} size={18} color={styles.link.color} />
    <Text style={[styles.itemTitle, styles.flexible]} numberOfLines={2}>{item.title}</Text>
    <Text style={styles.status}>{item.count}</Text>
  </>;
  return <>
    {image ?? <View style={styles.rowIcon}><Ionicons name={item.local ? icons[kind] : 'download-outline'}
      size={19} color={styles.link.color} /></View>}
    <View style={styles.flexible}>
      <Text style={styles.itemTitle} numberOfLines={2}>{item.title}</Text>
      <View style={styles.details}>
        <Text style={styles.status}>{item.status}</Text><Text style={styles.status}>{item.date}</Text>
      </View>
    </View>
  </>;
}

type NodeProps = Omit<TreeProps, 'children'> & Drag & { item: TreeRow; offset: number };

function TreeNode({ item, view, menu, drag, enabled, preview, thumbnail, offset }: NodeProps) {
  const styles = useTreeStyles();
  const folder = item.kind === 'folder';
  const move = view.tree.movable(item);
  const options = view.kind === 'mind-map' && !folder;
  const clear = item.virtual && view.actions(item).find(action => action.key === 'clear');
  const { width, height } = useWindowDimensions();
  const [top, setTop] = useState(-Infinity);
  const visible = view.active && top >= offset - height && top < offset + height * 1.5;
  const open = (point: { x: number; y: number }) => menu.open({ ...point, id: item.id, title: item.title,
    kind: item.kind });
  const inset = (folder ? 13 : 18) + Math.min(18 * item.depth, width * .35);
  useEffect(() => () => { drag.rows.delete(item.id); }, [drag, item.id]);
  return <View onLayout={event => {
    drag.rows.set(item.id, event.nativeEvent.layout);
    if (thumbnail) setTop(event.nativeEvent.layout.y);
  }}
    style={[styles.node, preview?.item.id === item.id && styles.pressed, preview?.target === item.id && styles.add]}>
    <ContextPressable title={item.title} expanded={folder ? item.expanded : undefined}
      select={() => menu.select(item)}
      openMenu={open}
      style={({ pressed }) => [styles.row, styles.flexible, folder && styles.folderRow, pressed && styles.pressed,
        { paddingStart: inset, paddingEnd: move || options || clear ? 2 : 18 }]}>
      <RowContents item={item} kind={view.kind} image={!folder ? thumbnail?.(item.id, visible) : undefined} />
    </ContextPressable>
    {clear && <Pressable accessibilityRole="button" style={styles.more} accessibilityLabel={clear.label}
      disabled={!enabled} onPress={clear.run}>
      <MaterialCommunityIcons name={folder ? 'eraser' : 'close'} size={18} color={styles.status.color} />
    </Pressable>}
    {move && <GestureDetector gesture={treeGesture(drag, item, enabled)}>
      <Pressable accessibilityRole="button" accessibilityLabel={view.tree.moveLabel(item)}
        style={[styles.grip, options && { marginEnd: 0 }]} disabled={!enabled} onPress={() => view.tree.askMove(item)}>
        <MaterialCommunityIcons name="drag-vertical" size={19} color={styles.status.color} />
      </Pressable>
    </GestureDetector>}
    {options && <Pressable accessibilityRole="button" style={styles.more}
      accessibilityLabel={t('client.mindMap.fileMenu', { name: item.title })}
      onPress={({ nativeEvent }) => open({ x: nativeEvent.pageX, y: nativeEvent.pageY })}>
      <Feather name="more-horizontal" size={18} color={styles.status.color} />
    </Pressable>}
    {preview?.target === item.id && <View style={styles.highlight} pointerEvents="none" />}
  </View>;
}

function Preview({ view, drag, preview }: Pick<TreeProps, 'view'> & Drag) {
  const styles = useTreeStyles();
  if (!preview) return null;
  const { target, item } = preview;
  const title = target === rootFolder ? t('client.notes.root')
    : target && view.tree.library.folders.index.folders.get(target)?.title;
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

export function LibraryTree({ view, menu, children, thumbnail }: TreeProps) {
  const { tree, loaded, loadingFailed, kind } = view;
  const { entries, search } = tree;
  const [offset, setOffset] = useState(0);
  const { height } = useWindowDimensions();
  const step = Math.max(1, height / 3);
  const styles = useTreeStyles();
  const state = useTreeDrag(view);
  return <>
    <TreeTools view={view} {...state} />
    {children}
    <View ref={state.drag.list} collapsable={false} style={styles.flexible}>
      <IndicatorScrollView fill label={view.title} thumbColor={styles.status.color}
        scrollRef={state.drag.scrollRef} onScroll={event => {
          state.drag.onScroll(event);
          if (thumbnail) setOffset(Math.floor(event.nativeEvent.contentOffset.y / step) * step);
        }}>
        {!loaded && !loadingFailed && <ActivityIndicator />}
        {loaded && !entries.length && (search.trim()
          ? <Text style={styles.caption}>{view.noResults}</Text>
          : <LibraryWelcome icon={kind === 'notes' ? 'create-outline' : icons[kind]}
            balancePrivacy={kind === 'presentations'}
            title={view.empty} createLabel={view.createLabel} privacy={view.hint} create={tree.create} />)}
        {entries.map(item => <TreeNode key={item.id} view={view} item={item} menu={menu}
          thumbnail={thumbnail} offset={offset} {...state} />)}
      </IndicatorScrollView>
      <Preview view={view} {...state} />
    </View>
  </>;
}
