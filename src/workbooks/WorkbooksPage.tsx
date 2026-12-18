import { useLayoutEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { WorkbookLibrary } from '../../vendor/shared/workbooks/library';
import { useWorkbooks, type WorkbookView } from '../../vendor/shared/workbooks/useWorkbooks';
import { LibraryPage } from '../discovery/LibraryPage';
import { useLibraryStyles } from '../discovery/libraryStyles';
import { t } from '../i18n';
import { NativeEditor } from './NativeEditor';

interface Props { library: WorkbookLibrary; onBack(): void; onEditingChange(editing: boolean): void }

export function WorkbooksPage({ library, onBack, onEditingChange }: Props) {
  const view = useWorkbooks(library, onBack);
  const editing = !!view.current;
  useLayoutEffect(() => {
    onEditingChange(editing);
    return () => onEditingChange(false);
  }, [editing, onEditingChange]);
  const notice = view.message ? <Notice view={view} /> : undefined;
  return <LibraryPage view={view.list} back={view.back} notice={notice}>
    {notice}
    {view.current && <NativeEditor view={view} />}
  </LibraryPage>;
}

function Notice({ view }: { view: WorkbookView }) {
  const styles = useLibraryStyles();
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
