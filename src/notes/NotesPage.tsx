import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import * as Clipboard from 'expo-clipboard';
import { LibraryAction as Action, LibraryWelcome } from '../discovery/LibraryControls';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { ContextPressable } from '../components/ContextPressable';
import { t } from '../i18n';
import { useThemeColor } from '../theme/store';
import type { NoteLibrary } from '../../vendor/shared/notes/library';
import { useNotes, type NoteDownloads, type NotesView } from '../../vendor/shared/notes/useNotes';
import { NativeEditor } from './NativeEditor';
import { useNotesStyles } from './notesStyles';
import { nativeNoteFiles } from './noteFiles';
import { NoteMenu, type NoteAnchor } from './NoteMenu';
import { NoteDrop } from './NoteDrop';

function Notice({ view }: { view: NotesView }) {
  const styles = useNotesStyles();
  return <>
    {!!view.notice && <View style={styles.banner}>
      <Text accessibilityLiveRegion="polite" style={[styles.message, view.openDownloads && styles.downloadMessage]}>
        {view.notice}
      </Text>
      {view.openDownloads && <Pressable accessibilityRole="button" onPress={view.openDownloads}
        style={[styles.action, styles.viewDownload]}>
        <Text style={styles.link}>{t('client.mobile.view.db8db0')}</Text>
      </Pressable>}
      {view.canRetry && <Pressable accessibilityRole="button" onPress={() => void view.retry()} style={styles.action}>
        <Text style={styles.link}>{t('client.notes.retry')}</Text>
      </Pressable>}
      {view.dismissible && <Action label={t('client.notes.dismiss')} icon="close"
        onPress={() => view.library.notify()} />}
    </View>}
    {!!view.newer && <View style={styles.banner}>
      <Text style={styles.message}>{view.newer}</Text>
      <Pressable accessibilityRole="button" onPress={() => void view.library.latest()}
        disabled={view.library.fetching} style={styles.action}>
        <Text style={styles.link}>{t('client.notes.latest')}</Text>
      </Pressable>
    </View>}
  </>;
}

function useNoteMenu(view: NotesView) {
  const [anchor, setAnchor] = useState<NoteAnchor>();
  const menuOpen = useRef(false);
  const backAction = useRef(view.back);
  backAction.current = view.back;
  const close = () => { menuOpen.current = false; setAnchor(undefined); };
  useEffect(() => {
    if (!view.active || view.row) close();
  }, [view.active, view.row?.id]);
  useEffect(() => {
    if (!view.active) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (menuOpen.current) close();
      else backAction.current();
      return true;
    });
    return () => back.remove();
  }, [view.active]);
  return {
    anchor, close,
    open(point: NoteAnchor) { menuOpen.current = true; setAnchor(point); },
    // Releasing an Android secondary click can also trigger the underlying Pressable.
    select(id: string) { if (!menuOpen.current) void view.library.open(id); },
  };
}

function NoteList({ view, menu }: { view: NotesView; menu: ReturnType<typeof useNoteMenu> }) {
  const { entries, library } = view;
  const styles = useNotesStyles();
  const color = useThemeColor();
  const muted = color('#718078', 'muted');
  return <>
    <View style={styles.search}>
      <Ionicons name="search" size={16} color={muted} />
      <TextInput style={styles.input} value={view.search} onChangeText={view.setSearch} returnKeyType="search"
        placeholderTextColor={muted} placeholder={t('client.notes.search')} accessibilityLabel={t('client.notes.search')} />
    </View>
    <Notice view={view} />
    <IndicatorScrollView fill label={t('client.notes.title')} thumbColor={muted}>
      {!library.loaded && !library.storageError && <ActivityIndicator />}
      {library.loaded && !entries.length && (view.search.trim()
        ? <Text style={styles.caption}>{t('client.notes.noResults')}</Text> : <LibraryWelcome icon="create-outline"
          title={t('client.notes.empty')} createLabel={t('client.notes.create')} privacy={view.privacy} create={view.create} />)}
      {entries.map(item => <ContextPressable key={item.id} title={item.title}
        select={() => menu.select(item.id)}
        openMenu={point => menu.open({ ...point, id: item.id, title: item.title })}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <View style={styles.rowIcon}><Ionicons name={item.local ? 'document-text-outline' : 'download-outline'}
          size={19} color={color('#078762', 'accent')} /></View>
        <View style={styles.flexible}>
          <Text style={styles.rowTitle} numberOfLines={1}>{item.title}</Text>
          <View style={styles.details}>
            <Text style={styles.status}>{item.status}</Text><Text style={styles.status}>{item.date}</Text>
          </View>
        </View>
      </ContextPressable>)}
    </IndicatorScrollView>
    {entries.length > 0 && <View style={styles.footer}>
      <View style={styles.rowIcon}><Ionicons name="lock-closed-outline" size={14} color={muted} /></View>
      <Text style={styles.status}>{view.privacy}</Text>
    </View>}
  </>;
}

function NoteEditor({ view }: { view: NotesView }) {
  const { library, row, copy, language } = view;
  const styles = useNotesStyles();
  const color = useThemeColor();
  return <>
    <Notice view={view} />
    <TextInput style={styles.name} placeholderTextColor={color('#718078', 'muted')} editable={!!copy}
      accessibilityLabel={t('client.notes.titleHint')} placeholder={t('client.notes.titleHint')}
      value={copy?.title ?? row?.remote?.title ?? ''} onChangeText={title => library.edit({ title })} />
    {copy ? <NativeEditor key={library.editorKey + language} view={view} />
      : library.fetching && <ActivityIndicator />}
  </>;
}

interface NotesProps { library: NoteLibrary; onBack(): void; downloads: NoteDownloads }

export function NotesPage({ library, onBack, downloads }: NotesProps) {
  const view = useNotes(library, onBack, nativeNoteFiles, downloads);
  const menu = useNoteMenu(view);
  const { row } = view;
  const styles = useNotesStyles();
  const remove = () => Alert.alert(t('client.notes.delete'), view.deleteMessage, [
    { text: t('client.notes.cancel'), style: 'cancel' },
    { text: t('client.notes.delete'), style: 'destructive', onPress: () => {
      if (library.active === row?.id) library.remove();
    } },
  ]);
  return <NoteDrop view={view}>
    <View style={styles.header}>
      <Action label={t(row ? 'client.notes.back' : 'client.discovery.back')}
        icon={row ? 'arrow-back' : 'chevron-back'} onPress={view.back} />
      {row ? <Text style={[styles.status, styles.flexible]}>{view.status}</Text>
        : <Text accessibilityRole="header" style={styles.heading}>{t('client.notes.title')}</Text>}
      <Action icon="refresh" label={t('client.notes.refresh')} disabled={library.syncing}
        onPress={() => void view.retry()} />
      {row ? <>
        <Action icon="download" label={t('client.notes.export')} disabled={!view.copy || view.files.busy}
          onPress={() => void view.files.exportNote(row.id)} />
        <Action icon={library.notice === 'copied' ? 'checkmark' : 'clipboard-outline'} label={t('client.notes.copyText')}
          disabled={!view.copy} onPress={() => void view.copyText(Clipboard.setStringAsync)} />
        <Action icon="trash-outline" label={t('client.notes.delete')} onPress={remove} />
      </> : <>
        <Action icon="upload" label={t('client.notes.import')} disabled={!library.loaded || view.files.busy}
          onPress={view.files.pick} />
        <Action icon="add" label={t('client.notes.create')} disabled={!library.loaded} onPress={view.create} />
      </>}
    </View>
    {row ? <NoteEditor view={view} /> : <GestureHandlerRootView style={styles.page}>
      <NoteList view={view} menu={menu} />
    </GestureHandlerRootView>}
    {menu.anchor && <NoteMenu anchor={menu.anchor} files={view.files} close={menu.close} />}
  </NoteDrop>;
}
