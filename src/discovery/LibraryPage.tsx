import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import type { LibraryList } from '../../vendor/shared/library/actions';
import type { TreeRow } from '../../vendor/shared/library/treeRows';
import { t } from '../i18n';
import { useLibraryFooter } from './AgentLauncher';
import { LibraryAction as Action } from './LibraryControls';
import { LibraryDialog } from './LibraryDialog';
import { LibraryMenu, type LibraryAnchor } from './LibraryMenu';
import { LibraryTree, type LibraryPreview } from './LibraryTree';
import { useTreeStyles } from './treeStyles';

function useLibraryMenu(view: LibraryList, back: () => void) {
  const [anchor, setAnchor] = useState<LibraryAnchor>();
  const menuOpen = useRef(false);
  const backAction = useRef(back);
  backAction.current = back;
  const close = () => { menuOpen.current = false; setAnchor(undefined); };
  useEffect(() => {
    if (!view.active || view.selected) close();
  }, [view.active, view.selected]);
  useEffect(() => {
    if (!view.active) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (menuOpen.current) close();
      else backAction.current();
      return true;
    });
    return () => subscription.remove();
  }, [view.active]);
  return {
    anchor, close,
    open(point: LibraryAnchor) { if (!view.busy) { menuOpen.current = true; setAnchor(point); } },
    // Releasing an Android secondary click can also trigger the underlying Pressable.
    select(item: TreeRow) { if (!menuOpen.current && !view.busy) view.tree.select(item); },
  };
}

function Header({ view }: { view: LibraryList }) {
  const styles = useTreeStyles();
  const { refresh, importFile, tree } = view;
  const disabled = !view.loaded || view.busy;
  return <>
    <View style={styles.header}>
      <Action label={t('client.discovery.back')} icon="chevron-back" onPress={view.back} />
      <Text accessibilityRole="header" style={styles.heading}>{view.title}</Text>
      {refresh && <Action icon="refresh" label={refresh.label} disabled={refresh.busy} onPress={refresh.run} />}
      {importFile && <Action icon="upload" label={importFile.label} disabled={disabled}
        onPress={() => importFile.run()} />}
      <Action icon="add" label={view.createLabel} disabled={disabled} onPress={tree.create} />
    </View>
    <View style={[styles.search, { marginBottom: 4 }]}>
      <Ionicons name="search" size={16} color={styles.status.color} />
      <TextInput style={styles.input} value={tree.search} onChangeText={tree.setSearch} returnKeyType="search"
        placeholderTextColor={styles.status.color} placeholder={view.searchLabel}
        accessibilityLabel={view.searchLabel} />
    </View>
  </>;
}

interface Props {
  view: LibraryList;
  back?(): void;
  notice?: ReactNode;
  thumbnail?: LibraryPreview;
  children?: ReactNode;
}

export function LibraryPage({ view, notice, thumbnail, back, children }: Props) {
  const styles = useTreeStyles();
  const menu = useLibraryMenu(view, back ?? view.back);
  const footer = view.tree.entries.length > 0;
  const measureFooter = useLibraryFooter(view.active && !view.selected && footer);
  return <View style={[styles.page, !view.active && styles.hidden]}>
    {view.selected ? children : <GestureHandlerRootView style={styles.page}>
      <Header view={view} />
      <LibraryTree view={view} menu={menu} thumbnail={thumbnail}>{notice}</LibraryTree>
      {footer && <View style={styles.footer} onLayout={measureFooter}>
        <View style={styles.rowIcon}>
          <Ionicons name={view.offline ? 'cloud-offline-outline' : 'lock-closed-outline'}
            size={14} color={styles.status.color} />
        </View>
        <Text style={styles.status}>{view.hint}</Text>
      </View>}
      {menu.anchor && <LibraryMenu anchor={menu.anchor} view={view} close={menu.close} />}
    </GestureHandlerRootView>}
    {view.dialog && <LibraryDialog dialog={view.dialog} />}
  </View>;
}
