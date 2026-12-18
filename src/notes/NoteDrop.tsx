import { useEffect, useState, type ReactNode } from 'react';
import { requireNativeComponent, Text, View, type NativeSyntheticEvent, type ViewProps } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { toByteArray } from 'base64-js';
import { maxNoteBytes } from '../../vendor/shared/notes/model';
import type { NotesView } from '../../vendor/shared/notes/useNotes';
import { t } from '../i18n';
import { useTreeStyles } from '../discovery/treeStyles';

type Drop = { state: 'over' | 'leave' | 'importFailed' | 'importLimit' | 'fileType' }
  | { state: 'drop'; files: { name: string; size: number; data: string }[] };

const DropArea = requireNativeComponent<ViewProps & {
  maxDropBytes: number;
  onNoteDrop(event: NativeSyntheticEvent<Drop>): void;
}>('NoteDrop');

export function NoteDrop({ view, children }: { view: NotesView; children: ReactNode }) {
  const [over, setOver] = useState(false);
  const styles = useTreeStyles();
  const enabled = view.active && view.library.loaded && !view.files.busy && !view.dialog;
  useEffect(() => { if (!enabled) setOver(false); }, [enabled]);
  const handle = ({ nativeEvent: event }: NativeSyntheticEvent<Drop>) => {
    setOver(event.state === 'over');
    if (!enabled || event.state === 'over' || event.state === 'leave') return;
    if (event.state !== 'drop') return view.library.notify(event.state);
    const selected = event.files.map(({ name, size, data }) => ({ name, size, read: async () => toByteArray(data) }));
    void view.files.importFiles(async () => selected);
  };
  return <DropArea style={[styles.page, !view.active && styles.hidden]}
    maxDropBytes={enabled ? maxNoteBytes : 0} onNoteDrop={handle}>
    {children}
    {enabled && over && <View style={styles.drop} pointerEvents="none">
      <Feather name="upload" size={22} color={styles.dropText.color} />
      <Text style={styles.dropText}>{t('client.notes.drop')}</Text>
    </View>}
  </DropArea>;
}
