import { useCallback, useMemo, useRef } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { randomUUID } from 'expo-crypto';
import { folderPreferences } from '../../vendor/shared/library/preferences';
import { PresentationLibrary } from '../../vendor/shared/presentation/library';
import { usePresentations } from '../../vendor/shared/presentation/usePresentations';
import { t } from '../i18n';
import { LibraryPage } from './LibraryPage';
import { useLibraryStyles } from './libraryStyles';
import { nativeLibraryStorage } from './nativeLibraryStorage';
import { pickPresentation, savePresentationCopy } from './presentationFiles';
import { PresentationPage } from './PresentationPage';
import { nativePresentationStore } from './presentationStore';

interface Props { scope: string; onBack(): void; onEditingChange(editing: boolean): void }

function Notice({ view }: { view: ReturnType<typeof usePresentations> }) {
  const styles = useLibraryStyles();
  return <View style={styles.banner}>
    <Text accessibilityLiveRegion="polite" style={styles.message}>{view.message}</Text>
    {view.retry && <Pressable accessibilityRole="button" style={styles.action} onPress={view.retry}>
      <Text style={styles.link}>{t('client.workbooks.retry')}</Text>
    </Pressable>}
    {view.dismiss && <Pressable accessibilityRole="button" accessibilityLabel={t('client.workbooks.dismiss')}
      style={styles.action} onPress={view.dismiss}>
      <Ionicons name="close" size={20} color={styles.link.color} />
    </Pressable>}
  </View>;
}

export function PresentationLibraryPage({ scope, onBack, onEditingChange }: Props) {
  const library = useMemo(() => new PresentationLibrary({
    scope, store: nativePresentationStore(scope), randomId: randomUUID,
    preferences: folderPreferences('presentations', nativeLibraryStorage),
  }), [scope]);
  const flush = useRef<(() => Promise<boolean>) | null>(null);
  const view = usePresentations(library, { onBack, pick: pickPresentation, saveCopy: savePresentationCopy,
    flush: async () => flush.current?.() ?? false });
  const { current } = view;
  const id = current?.info.id;
  const close = useRef<(() => void) | null>(null);
  const save = useCallback(async (name: string, bytes: Uint8Array) => {
    if (!id || library.current?.info.id !== id) return false;
    return library.save(bytes, name);
  }, [library, id]);
  async function reload() {
    const data = id && await library.read(id);
    if (data) return { name: data.info.name, bytes: data.bytes };
  }
  const notice = view.message ? <Notice view={view} /> : undefined;
  return <LibraryPage view={view.list} back={() => (close.current ?? view.back)()} notice={notice}>
    {notice}
    {current && <View style={{ flex: 1 }} pointerEvents={library.replacing ? 'none' : 'auto'}>
      <PresentationPage key={id + ':' + library.editorKey} initial={{ name: current.info.name, bytes: current.bytes }}
        closeRef={close} flushRef={flush} onDirtyChange={library.editorChanged} assistant={view.assistant}
        onBack={view.back} onEditingChange={onEditingChange} onSave={save} reload={reload} />
    </View>}
  </LibraryPage>;
}
