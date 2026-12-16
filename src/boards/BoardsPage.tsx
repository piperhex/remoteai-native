import { useEffect, useRef } from 'react';
import { ActivityIndicator, Alert, BackHandler, Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { BoardLibrary } from '../../vendor/shared/boards/library';
import { useBoards, type BoardsView } from '../../vendor/shared/boards/useBoards';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { LibraryAction as Action, LibraryWelcome } from '../discovery/LibraryControls';
import { useLibraryStyles } from '../discovery/libraryStyles';
import { t } from '../i18n';
import { useThemeColor } from '../theme/store';
import { createThemedStyles } from '../theme/styles';
import { NativeBoard } from './NativeBoard';

const useBoardStyles = createThemedStyles(color => ({
  header: { borderBottomWidth: 1, borderBottomColor: color('#e2e8e6', 'border') },
  title: { flex: 1, paddingHorizontal: 6 },
  name: { paddingHorizontal: 0 },
  row: { alignItems: 'center', borderBottomWidth: 1, borderBottomColor: color('#e2e8e6', 'border') },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
}));

function Header({ view }: { view: BoardsView }) {
  const { row, copy, library } = view;
  const styles = useLibraryStyles();
  const board = useBoardStyles();
  const color = useThemeColor();
  const remove = () => Alert.alert(t('client.boards.delete'), view.deleteMessage, [
    { text: t('client.boards.cancel'), style: 'cancel' },
    { text: t('client.boards.delete'), style: 'destructive', onPress: () => {
      if (row && library.active === row.id) library.remove();
    } },
  ]);
  return <View style={[styles.header, board.header]}>
    <Action label={t(row ? 'client.boards.back' : 'client.discovery.back')}
      icon={row ? 'arrow-back' : 'chevron-back'} onPress={view.back} />
    {row ? <View style={board.title}>
      <TextInput style={[styles.rowTitle, board.name]} placeholderTextColor={color('#718078', 'muted')}
        editable={!!copy} accessibilityLabel={t('client.boards.titleHint')} placeholder={t('client.boards.titleHint')}
        value={copy?.title ?? row.remote?.title ?? ''} onChangeText={title => library.rename(title)} />
      <Text style={styles.status}>{view.status}</Text>
    </View> : <Text accessibilityRole="header" style={styles.heading}>{t('client.boards.title')}</Text>}
    <Action icon="refresh" label={t('client.boards.refresh')} disabled={library.syncing || library.fetching}
      onPress={() => void view.retry()} />
    {row ? <Action icon="trash-outline" label={t('client.boards.delete')} onPress={remove} />
      : <Action icon="add" label={t('client.boards.create')} disabled={!library.loaded} onPress={view.create} />}
  </View>;
}

function Notice({ view }: { view: BoardsView }) {
  const styles = useLibraryStyles();
  return <>
    {!!view.notice && <View style={styles.banner}>
      <Text accessibilityLiveRegion="polite" style={styles.message}>{view.notice}</Text>
      {view.canRetry && <Pressable accessibilityRole="button" onPress={() => void view.retry()} style={styles.action}>
        <Text style={styles.link}>{t('client.boards.retry')}</Text>
      </Pressable>}
      {view.dismissible && <Action label={t('client.boards.dismiss')} icon="close"
        onPress={() => view.library.notify()} />}
    </View>}
    {!!view.newer && !view.library.fetching && <View style={styles.banner}>
      <Text style={styles.message}>{view.newer}</Text>
      <Pressable accessibilityRole="button" onPress={() => void view.library.latest()} style={styles.action}>
        <Text style={styles.link}>{t('client.boards.latest')}</Text>
      </Pressable>
    </View>}
  </>;
}

function BoardList({ view }: { view: BoardsView }) {
  const { library, entries } = view;
  const styles = useLibraryStyles();
  const board = useBoardStyles();
  const color = useThemeColor();
  const muted = color('#718078', 'muted');
  return <>
    <View style={styles.search}>
      <Ionicons name="search" size={16} color={muted} />
      <TextInput style={styles.input} value={view.search} onChangeText={view.setSearch} returnKeyType="search"
        placeholderTextColor={muted} placeholder={t('client.boards.search')} accessibilityLabel={t('client.boards.search')} />
    </View>
    <Notice view={view} />
    <IndicatorScrollView fill label={t('client.boards.title')} thumbColor={muted}>
      {!library.loaded && !library.storageError && <ActivityIndicator />}
      {library.loaded && !entries.length && (view.search.trim()
        ? <Text style={styles.caption}>{t('client.boards.noResults')}</Text>
        : <LibraryWelcome icon="easel-outline" title={t('client.boards.empty')} createLabel={t('client.boards.create')}
          privacy={view.privacy} create={view.create} />)}
      {entries.map(item => <Pressable key={item.id} accessibilityRole="button"
        onPress={() => void library.open(item.id)} style={({ pressed }) => [styles.row, board.row, pressed && styles.pressed]}>
        <Ionicons name={item.local ? 'easel-outline' : 'cloud-download-outline'}
          size={20} color={color('#078762', 'accent')} />
        <View style={styles.flexible}>
          <Text style={styles.rowTitle} numberOfLines={1}>{item.title}</Text>
          <View style={styles.details}>
            <Text style={styles.status}>{item.status}</Text><Text style={styles.status}>{item.date}</Text>
          </View>
        </View>
        <Ionicons name="chevron-forward" size={17} color={muted} />
      </Pressable>)}
    </IndicatorScrollView>
    {entries.length > 0 && <View style={styles.footer}>
      <View style={styles.rowIcon}><Ionicons name="lock-closed-outline" size={14} color={muted} /></View>
      <Text style={styles.status}>{view.privacy}</Text>
    </View>}
  </>;
}

export function BoardsPage({ library, onBack }: { library: BoardLibrary; onBack(): void }) {
  const view = useBoards(library, onBack);
  const styles = useLibraryStyles();
  const board = useBoardStyles();
  const color = useThemeColor();
  const back = useRef(view.back);
  back.current = view.back;
  useEffect(() => {
    if (!view.active) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back.current(); return true; });
    return () => subscription.remove();
  }, [view.active]);
  return <View style={[styles.page, !view.active && styles.hidden]}>
    <Header view={view} />
    {view.row ? <>
      <Notice view={view} />
      {view.copy ? <NativeBoard key={view.editorKey} view={view} /> : <View style={board.loading}>
        {library.fetching ? <ActivityIndicator />
          : <Ionicons name="cloud-download-outline" size={40} color={color('#718078', 'muted')} />}
      </View>}
    </> : <BoardList view={view} />}
  </View>;
}
