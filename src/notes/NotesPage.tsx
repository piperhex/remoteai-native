import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { LibraryAction as Action } from '../discovery/LibraryControls';
import { LibraryPage } from '../discovery/LibraryPage';
import { t } from '../i18n';
import { useThemeColor } from '../theme/store';
import type { NoteLibrary } from '../../vendor/shared/notes/library';
import { useNotes, type NoteDownloads, type NotesView } from '../../vendor/shared/notes/useNotes';
import { NativeEditor } from './NativeEditor';
import { useTreeStyles } from '../discovery/treeStyles';
import { nativeNoteFiles } from './noteFiles';
import { NoteDrop } from './NoteDrop';

function Notice({ view }: { view: NotesView }) {
  const styles = useTreeStyles();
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

function NoteEditor({ view }: { view: NotesView }) {
  const { library, row, copy, language } = view;
  const styles = useTreeStyles();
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
  const { row } = view;
  const styles = useTreeStyles();
  return <NoteDrop view={view}>
    <LibraryPage view={view.list} back={view.back} notice={<Notice view={view} />}>
      {row && <>
        <View style={styles.header}>
          <Action label={t('client.notes.back')} icon="arrow-back" onPress={view.back} />
          <Text style={[styles.status, styles.flexible]}>{view.status}</Text>
          <Action icon="refresh" label={t('client.notes.refresh')} disabled={library.syncing}
            onPress={() => void view.retry()} />
          <Action icon="download" label={t('client.notes.export')} disabled={!view.copy || view.files.busy}
            onPress={() => void view.files.exportNote(row.id)} />
          <Action icon={library.notice === 'copied' ? 'checkmark' : 'clipboard-outline'}
            label={t('client.notes.copyText')} disabled={!view.copy}
            onPress={() => void view.copyText(Clipboard.setStringAsync)} />
          <Action icon="trash-outline" label={t('client.notes.delete')} onPress={() => view.ask('delete', row.id)} />
        </View>
        <NoteEditor view={view} />
      </>}
    </LibraryPage>
  </NoteDrop>;
}
