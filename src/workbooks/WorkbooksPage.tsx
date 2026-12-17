import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, Text, TextInput, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Feather, Ionicons } from '@expo/vector-icons';
import type { WorkbookLibrary } from '../../vendor/shared/workbooks/library';
import { useWorkbooks, type WorkbookView } from '../../vendor/shared/workbooks/useWorkbooks';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { ContextPressable } from '../components/ContextPressable';
import { t } from '../i18n';
import { useNotesStyles } from '../notes/notesStyles';
import { useThemeColor } from '../theme/store';
import { NativeEditor } from './NativeEditor';
import { type Anchor, WorkbookDialog, WorkbookMenu } from './WorkbookDialogs';

interface Props { library: WorkbookLibrary; onBack(): void; onEditingChange(editing: boolean): void }

function useFileMenu(view: WorkbookView) {
  const [anchor, setAnchor] = useState<Anchor>();
  const menu = useRef(false);
  const back = useRef(view.back);
  back.current = view.back;
  const close = () => { menu.current = false; setAnchor(undefined); };
  useEffect(() => {
    if (!view.active || view.current) close();
  }, [view.active, view.current?.id]);
  useEffect(() => {
    if (!view.active) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (menu.current) close();
      else back.current();
      return true;
    });
    return () => subscription.remove();
  }, [view.active]);
  return { anchor, close,
    show(item: Anchor) { menu.current = true; setAnchor(item); },
    select(id: string) { if (!menu.current) void view.library.open(id); },
  };
}

export function WorkbooksPage({ library, onBack, onEditingChange }: Props) {
  const view = useWorkbooks(library, onBack);
  const menu = useFileMenu(view);
  const styles = useNotesStyles();
  const editing = !!view.current;
  useLayoutEffect(() => {
    onEditingChange(editing);
    return () => onEditingChange(false);
  }, [editing, onEditingChange]);
  return <GestureHandlerRootView style={[styles.page, !view.active && styles.hidden]}>
    {!view.current && <Header view={view} />}
    {!!view.message && <Notice view={view} />}
    {view.current ? <NativeEditor view={view} /> : <List view={view} menu={menu} />}
    {menu.anchor && <WorkbookMenu anchor={menu.anchor} close={menu.close} view={view} />}
    <WorkbookDialog view={view} />
  </GestureHandlerRootView>;
}

function Header({ view }: { view: WorkbookView }) {
  const styles = useNotesStyles();
  const color = useThemeColor();
  const muted = color('#718078', 'muted');
  const disabled = !view.library.loaded || view.library.locked;
  return <>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.discovery.back')}
        style={styles.action} onPress={view.onBack}>
        <Ionicons name="chevron-back" size={22} color={styles.heading.color} />
      </Pressable>
      <Text accessibilityRole="header" style={styles.heading}>{t('client.workbooks.title')}</Text>
      {view.library.signedIn && <Pressable accessibilityRole="button" accessibilityLabel={t('client.workbooks.refresh')}
        style={styles.action} disabled={view.library.syncing || view.library.fetching}
        onPress={() => void view.library.refresh()}>
        {view.library.syncing ? <ActivityIndicator size="small" color={styles.link.color} />
          : <Feather name="refresh-cw" size={16} color={styles.heading.color} />}
      </Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.workbooks.import')} disabled={disabled}
        style={({ pressed }) => [styles.action, (pressed || disabled) && styles.pressed]}
        onPress={() => view.run('import')}>
        <Feather name="upload" size={18} color={styles.heading.color} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t('client.workbooks.create')} disabled={disabled}
        style={({ pressed }) => [styles.action, styles.add, (pressed || disabled) && styles.pressed]}
        onPress={() => view.run('create')}>
        <Ionicons name="add" size={22} color={styles.link.color} />
      </Pressable>
    </View>
    <View style={styles.search}>
      <Ionicons name="search" size={16} color={muted} />
      <TextInput style={styles.input} value={view.search} onChangeText={view.setSearch} returnKeyType="search"
        placeholderTextColor={muted} placeholder={t('client.workbooks.search')}
        accessibilityLabel={t('client.workbooks.search')} />
    </View>
  </>;
}

function Notice({ view }: { view: WorkbookView }) {
  const styles = useNotesStyles();
  const { library } = view;
  const close = t(library.fetching ? 'client.workbooks.cancel' : 'client.workbooks.dismiss');
  return <View style={styles.banner}>
    <Text accessibilityLiveRegion="polite" style={styles.message}>{view.message}</Text>
    {view.action && <Pressable accessibilityRole="button" style={styles.action}
      onPress={view.action}>
      <Text style={styles.link}>{view.label}</Text>
    </Pressable>}
    <Pressable accessibilityRole="button" accessibilityLabel={close} style={styles.action}
      onPress={view.dismiss}><Ionicons name="close" size={20} color={styles.link.color} /></Pressable>
  </View>;
}

function List({ view, menu }: { view: WorkbookView; menu: ReturnType<typeof useFileMenu> }) {
  const styles = useNotesStyles();
  const { library, rows } = view;
  return <>
    <IndicatorScrollView fill label={t('client.workbooks.title')} thumbColor={styles.status.color}>
      {!library.loaded && !library.issue && <ActivityIndicator />}
      {library.loaded && !rows.length && (view.search.trim()
        ? <Text style={styles.caption}>{t('client.workbooks.noResults')}</Text> : <Welcome view={view} />)}
      {rows.map(info => <ContextPressable key={info.id} title={info.name} select={() => menu.select(info.id)}
        openMenu={point => menu.show({ ...point, info })}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <View style={styles.rowIcon}><Feather name="grid" size={19} color={styles.link.color} /></View>
        <View style={styles.flexible}>
          <Text numberOfLines={1} style={styles.rowTitle}>{info.name}</Text>
          <View style={styles.details}>
            <Text style={styles.status}>{view.status(info)}</Text>
            <Text style={styles.status}>{view.date.format(info.updated)}</Text>
          </View>
        </View>
      </ContextPressable>)}
    </IndicatorScrollView>
    {!!library.rows.length && <View style={styles.footer}>
      <Feather name={library.offline ? 'cloud-off' : 'lock'} size={14} color={styles.status.color} />
      <Text style={styles.status}>{view.hint}</Text>
    </View>}
  </>;
}

function Welcome({ view }: { view: WorkbookView }) {
  const styles = useNotesStyles();
  return <View style={styles.welcome}>
    <View style={styles.emblem}><Feather name="grid" size={36} color={styles.link.color} /></View>
    <Text style={styles.emptyTitle}>{t('client.workbooks.empty')}</Text>
    <Text style={styles.caption}>{view.hint}</Text>
    <Pressable accessibilityRole="button" onPress={() => view.run('create')} disabled={view.library.locked}
      style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
      <Ionicons name="add" size={17} color={styles.primaryText.color} />
      <Text style={styles.primaryText}>{t('client.workbooks.create')}</Text>
    </Pressable>
  </View>;
}
