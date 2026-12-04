import { useContext, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { randomUUID } from 'expo-crypto';
import type { ExplorerEntry } from '../../vendor/shared/project-explorer/model';
import type { useMobileFiles } from '../../vendor/shared/project-explorer/useMobileFiles';
import type { ProjectBrowserClient } from '../../vendor/shared/project-browser/protocol';
import { useMobileFileActions, type DiscoveryFilesProps, type MobileFileActions }
  from '../../vendor/shared/project-explorer/useMobileFileActions';
import { useMobileFilePreview } from '../../vendor/shared/project-explorer/useMobileFilePreview';
import { entryNameError } from '../../vendor/shared/project-browser/entryActions';
import { fileResourceUrl } from '../../vendor/shared/file-preview/resourceAddress';
import { NativeBrowserContext } from '../browser/context';
import { projectBrowserHost } from '../chat/projectBrowserHost';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { LoungeFilePreviewContent } from '../lounge/LoungeFilePreviewContent';
import { displayError, t } from '../i18n';
import type { RemoteDevice } from '../types';
import { useFilesStyles } from './filesStyles';

function Preview({ client, entry }: { client: ProjectBrowserClient; entry: ExplorerEntry }) {
  const styles = useFilesStyles();
  const { result, failed } = useMobileFilePreview(client, entry, randomUUID);
  return result ? <LoungeFilePreviewContent {...result} /> : <Text style={styles.status} accessibilityLiveRegion="polite">
    {t(failed ? 'client.filePreview.unavailable' : 'client.projectBrowser.loading')}</Text>;
}

export function useEntryActions(browser: ReturnType<typeof useMobileFiles>, props: DiscoveryFilesProps<RemoteDevice>) {
  const navigation = useContext(NativeBrowserContext);
  const transfer = useMemo(() => new AbortController(), [props.client]);
  useEffect(() => () => transfer.abort(), [transfer]);
  return useMobileFileActions(browser, { ...props, host: projectBrowserHost(props.client, transfer.signal),
    preview: navigation ? entry => navigation.openResource({ url: fileResourceUrl(entry.path), title: entry.name,
      render: ({ active }) => active && <Preview client={props.client} entry={entry} /> }) : undefined });
}

const icons = { preview: 'eye', reference: 'message-square', createFile: 'file-plus', createFolder: 'folder-plus',
  cut: 'scissors', copy: 'copy', copyPath: 'link', paste: 'clipboard', rename: 'edit-2', delete: 'trash-2',
  download: 'download' } as const;

export function FileEntryActions({ actions, ready }: { actions: MobileFileActions; ready: boolean }) {
  const styles = useFilesStyles();
  const { prompt, entry, busy } = actions;
  const [name, setName] = useState(prompt?.action === 'rename' ? prompt.entry.name : '');
  const deleting = prompt?.action === 'delete';
  const invalid = prompt && !deleting && entryNameError(name);
  const close = prompt ? actions.cancel : actions.close;
  return <View style={styles.overlay} accessibilityViewIsModal>
    <Pressable accessible={false} style={styles.scrim} onPress={close} />
    <View style={[styles.card, styles.actionCard]}>
      <IndicatorScrollView label={t('client.projectBrowser.fileActions')} thumbColor={styles.meta.color}>
        <View style={styles.actionTitle}><Text style={[styles.name, styles.labels]}>{prompt?.entry.name ?? entry?.name}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('client.accounts.cancel')} style={styles.button}
            disabled={busy} onPress={close}><Feather name="x" size={18} color={styles.meta.color} /></Pressable></View>
        {entry && actions.items.map(item => <Pressable key={item.key} accessibilityRole="menuitem"
          disabled={item.disabled || !ready} accessibilityState={{ disabled: item.disabled || !ready }}
          onPress={() => actions.select(item.key)} style={[styles.action, (item.disabled || !ready) && styles.disabled]}>
          <Feather name={icons[item.key]} size={18} color={item.key === 'delete' ? styles.danger.color : styles.name.color} />
          <Text style={[styles.actionText, item.key === 'delete' && styles.danger]}>{t(item.label)}</Text>
        </Pressable>)}
        {prompt && <View style={styles.form}>
          {deleting ? <Text style={styles.actionText}>{t(prompt.entry.directory
            ? 'client.projectBrowser.thisWillDeleteTheFolderAndAllItsContentsIncluding'
            : 'client.projectBrowser.thisWillDeleteTheFileIncludingUnsavedChangesThisCannot')}</Text> : <>
            <Text style={styles.actionText}>{t(prompt.action === 'rename' ? 'client.projectBrowser.renamed'
              : prompt.action === 'createFile' ? 'client.projectBrowser.newFile' : 'client.projectBrowser.newFolder')}</Text>
            <TextInput autoFocus selectTextOnFocus value={name} editable={!busy} maxLength={255}
              accessibilityLabel={t('client.projectBrowser.name')} onChangeText={setName} style={styles.nameInput} />
          </>}
          {!!name && !!invalid && <Text style={styles.danger}>{t(invalid)}</Text>}
          {!!actions.error && <Text style={styles.danger}>{displayError(actions.error)}</Text>}
          <Pressable accessibilityRole="button" disabled={!ready || busy || !!invalid}
            onPress={() => void actions.confirm(name)} style={[styles.confirm, (!ready || busy || !!invalid) && styles.disabled]}>
            <Feather name="check" size={18} color={deleting ? styles.danger.color : styles.name.color} />
            <Text style={[styles.actionText, deleting && styles.danger]}>
              {t(deleting ? 'client.mobile.confirmDeletion' : 'client.projectBrowser.ok')}</Text></Pressable>
        </View>}
      </IndicatorScrollView>
    </View>
  </View>;
}
