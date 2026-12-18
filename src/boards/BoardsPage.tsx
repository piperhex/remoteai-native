import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { BoardLibrary } from '../../vendor/shared/boards/library';
import { useBoards, type BoardsView } from '../../vendor/shared/boards/useBoards';
import { LibraryPage } from '../discovery/LibraryPage';
import { LibraryAction as Action } from '../discovery/LibraryControls';
import { useLibraryStyles } from '../discovery/libraryStyles';
import { t } from '../i18n';
import { useThemeColor } from '../theme/store';
import { createThemedStyles } from '../theme/styles';
import { NativeBoard } from './NativeBoard';

const useBoardStyles = createThemedStyles(color => ({
  header: { borderBottomWidth: 1, borderBottomColor: color('#e2e8e6', 'border') },
  title: { flex: 1, paddingHorizontal: 6 },
  name: { paddingHorizontal: 0 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
}));

function Header({ view }: { view: BoardsView }) {
  const { row, copy, library } = view;
  const styles = useLibraryStyles();
  const board = useBoardStyles();
  const color = useThemeColor();
  return <View style={[styles.header, board.header]}>
    <Action label={t('client.boards.back')} icon="arrow-back" onPress={view.back} />
    <View style={board.title}>
      <TextInput style={[styles.rowTitle, board.name]} placeholderTextColor={color('#718078', 'muted')}
        editable={!!copy} accessibilityLabel={t('client.boards.titleHint')} placeholder={t('client.boards.titleHint')}
        value={copy?.title ?? row?.remote?.title ?? ''} onChangeText={title => library.rename(title)} />
      <Text style={styles.status}>{view.status}</Text>
    </View>
    <Action icon="refresh" label={t('client.boards.refresh')} disabled={library.syncing || library.fetching}
      onPress={() => void view.retry()} />
    <Action icon="trash-outline" label={t('client.boards.delete')} onPress={view.askDelete} />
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

export function BoardsPage({ library, onBack }: { library: BoardLibrary; onBack(): void }) {
  const view = useBoards(library, onBack);
  const board = useBoardStyles();
  const color = useThemeColor();
  return <LibraryPage view={view.list} back={view.back} notice={<Notice view={view} />}>
    <Header view={view} />
    <Notice view={view} />
    {view.copy ? <NativeBoard key={view.editorKey} view={view} /> : <View style={board.loading}>
      {library.fetching ? <ActivityIndicator />
        : <Ionicons name="cloud-download-outline" size={40} color={color('#718078', 'muted')} />}
    </View>}
  </LibraryPage>;
}
