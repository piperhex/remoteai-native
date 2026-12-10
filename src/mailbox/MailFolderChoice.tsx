import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { BottomSheet } from '../components/BottomSheet';
import { t } from '../i18n';
import { MailIcon, MailScroll } from './Controls';
import type { MailState } from './MailForms';
import { useMailStyles } from './styles';

export function MailFolderChoice({ state, navigated }: { state: MailState; navigated: () => void }) {
  const styles = useMailStyles();
  const [open, setOpen] = useState(false);
  const current = state.folders.find(folder => folder.id === state.folderId);
  const label = [t('client.mail.folders'), current?.label].filter(Boolean).join(', ');
  return <>
    <MailIcon icon="folder-outline" label={label} disabled={!state.folders.length} action={() => setOpen(true)} />
    {open && <BottomSheet visible title={t('client.mail.folders')} onClose={() => setOpen(false)} fullWidthContent>
      <MailScroll label={t('client.mail.folders')}>{state.folders.map(folder => {
        const selected = folder.id === state.folderId;
        return <Pressable key={folder.id} accessibilityRole="radio" accessibilityLabel={folder.accessibleLabel}
          accessibilityState={{ selected }} onPress={() => {
            setOpen(false); navigated(); if (!selected) void state.selectFolder(folder.id);
          }} style={({ pressed }) => [styles.option, selected && styles.selected, pressed && styles.pressed]}>
          <Ionicons name="folder-outline" size={19} color={styles.thumb.color} />
          <Text style={[styles.text, styles.optionMain]}>{folder.label}</Text>
          {selected && <Ionicons name="checkmark" size={18} color={styles.accent.color} />}
          {folder.count !== undefined && <Text style={styles.caption}>{folder.count}</Text>}
        </Pressable>;
      })}</MailScroll>
    </BottomSheet>}
  </>;
}
