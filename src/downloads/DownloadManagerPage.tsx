import { displayError } from '../i18n/index';
import { t, useLanguage } from '../i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Platform, Text, View, type FlatListProps } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Toast } from '../components/AppToast';
import { BottomSheet } from '../components/BottomSheet';
import { ScrollIndicatorThumb } from '../components/ScrollIndicatorThumb';
import type { AuthSession } from '../types';
import { DownloadBrowser } from './DownloadBrowser';
import { DownloadCard } from './DownloadCard';
import { canCopyDownloadLink, readDownloadLink } from './downloadLink';
import { DownloadEmptyState } from './DownloadEmptyState';
import { DownloadPageHeader } from './DownloadPageHeader';
import { DownloadRetrySettings } from './DownloadRetrySettings';
import { DownloadSources } from './DownloadSources';
import { useDownloadTasks } from './useDownloadTasks';
import type { DownloadTask } from './types';
import { useStyles } from './styles';
import { useDownloadSelection } from '../../vendor/shared/downloads/useDownloadSelection';
import { DownloadTaskHeading } from './DownloadTaskHeading';
import { downloadManager } from './manager';
import { canPreviewCompletedDownload } from '../../vendor/shared/downloads/previewCompletedDownload';
import { filePreviewKind } from '../../vendor/shared/file-preview/kinds';
import { useDownloadedFileActions } from './DownloadedFileActions';
import { DownloadOpenMenu, type DownloadMenuViewport } from './DownloadOpenMenu';
import { isMapDownload, mapDownloadReader, type OpenMapDownload } from '../../vendor/shared/mind-map/exportDownloads';
import { readMapDownload } from '../discovery/readMapFile';

async function copyDownloadLink(task: DownloadTask) {
  try {
    const url = await readDownloadLink(task);
    if (url && await Clipboard.setStringAsync(url)) {
      Toast.success(t('client.officialAccounts.linkCopied'));
      return;
    }
  } catch { /* Report the same failure for unavailable links and clipboard errors. */ }
  Toast.fail(t('client.app.couldNotCopyPleaseTryAgain'));
}

export function DownloadManagerPage({ session, onBack, fromDiscovery = true, onReference, onOpenMap }: {
  session: AuthSession; onBack: () => void; fromDiscovery?: boolean; onReference?: () => void;
  onOpenMap?: OpenMapDownload;
}) {
  const styles = useStyles();
  useLanguage();
  const state = useDownloadTasks(session);
  const { preview, reference } = useDownloadedFileActions(onReference);
  const [view, setView] = useState<'tasks' | 'project' | 'computer'>('tasks');
  const page = useRef<View>(null);
  const [viewport, setViewport] = useState<DownloadMenuViewport>();
  const [menu, setMenu] = useState<{ id: string; anchor: View }>();
  const { tasks, connection, busy, deleting, error, run, setDeleting, removeTasks, owner } = state;
  const { selected, toggle, allSelected, toggleAll } = useDownloadSelection(tasks, owner);
  const browsing = view !== 'tasks' && !!connection;
  const menuTask = menu && !busy ? tasks.find(task => task.id === menu.id && task.status === 'completed') : undefined;
  const closeMenu = () => setMenu(undefined);
  const previewAction = (item: DownloadTask) => preview && item.uri && canPreviewCompletedDownload(item, 'direct')
    ? () => { void run(item, async () => { preview(item); }); } : undefined;
  useEffect(() => {
    if (browsing) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (menuTask) setMenu(undefined); else onBack();
      return true;
    });
    return () => subscription.remove();
  }, [browsing, onBack, menuTask]);

  if (view !== 'tasks' && connection) return <DownloadBrowser
    key={`${connection.deviceId}:${view}:${connection.threadId ?? connection.cwd ?? ''}`}
    connection={connection} scope={view} back={() => setView('tasks')} />;

  return <View ref={page} collapsable={false} style={styles.page}
    onLayout={({ nativeEvent: { layout: { width, height } } }) => setViewport({ width, height })}>
    <View style={styles.pageContent} importantForAccessibility={menuTask ? 'no-hide-descendants' : 'auto'}>
      <DownloadPageHeader title={t('client.downloads.downloads')} back={onBack} action={<DownloadRetrySettings />}
        backLabel={t(fromDiscovery ? 'client.discovery.back' : 'client.mobile.back')} />
      <DownloadTaskList data={tasks} onScrollBeginDrag={menuTask ? closeMenu : undefined}
        ListHeaderComponent={<>
          {Platform.OS === 'android' && <DownloadSources connection={connection} browse={setView} />}
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{displayError(error)}</Text>}
          <DownloadTaskHeading count={tasks.length} selected={selected.size} busy={!!busy}
            allSelected={allSelected} toggleAll={toggleAll}
            remove={() => setDeleting(tasks.filter(task => selected.has(task.id)))} />
        </>}
        renderItem={({ item }) => <DownloadCard task={item} busy={!!busy}
          copyLink={canCopyDownloadLink(item) ? () => { void copyDownloadLink(item); } : undefined}
          selected={selected.has(item.id)} toggleSelection={() => toggle(item.id)}
          connected={!!item.website || !!item.mail || !!downloadManager.connectionForSource(item.source)?.ready}
          action={() => { void run(item, 'action'); }} share={() => { void run(item, 'share'); }}
          openPdf={filePreviewKind(item.name) === 'pdf' ? previewAction(item) : undefined}
          menuOpen={menuTask?.id === item.id} openMenu={anchor => setMenu({ id: item.id, anchor })}
          remove={() => setDeleting([item])} />}
        ListEmptyComponent={<DownloadEmptyState />} />
    </View>
    {menu && menuTask && viewport && <DownloadOpenMenu key={menu.id}
      placement={{ page, anchor: menu.anchor, viewport }} close={closeMenu} actions={{
        map: onOpenMap && menuTask.uri && isMapDownload(menuTask) ? () => {
          void run(menuTask, async () => onOpenMap(mapDownloadReader(menuTask,
            signal => readMapDownload(menuTask, signal))));
        } : undefined,
        open: () => { void run(menuTask, 'action'); },
        preview: previewAction(menuTask),
        reference: reference && menuTask.uri ? () => { void run(menuTask, () => reference(menuTask)); } : undefined,
      }} />}
    <BottomSheet visible={!!deleting.length} maxWidth={400} dismissible={!busy}
      title={t('client.downloads.deleteSelectedTitle', { count: deleting.length })}
      onClose={() => { if (!busy) setDeleting([]); }} actions={[
        { label: t("client.downloads.keep"), disabled: !!busy, onPress: () => setDeleting([]) },
        { label: t("client.projectBrowser.deleted"), tone: 'danger', disabled: !!busy,
          loading: !!busy, onPress: () => { void removeTasks(); } },
      ]}>
      <Text style={styles.text}>{t("client.mobile.deletesThePhoneSFileAndDownloadRecordTheOriginal")}</Text>
      {!!error && <Text style={styles.error}>{displayError(error)}</Text>}
    </BottomSheet>
  </View>;
}

type TaskListProps = Pick<FlatListProps<DownloadTask>,
  'data' | 'onScrollBeginDrag' | 'ListHeaderComponent' | 'renderItem' | 'ListEmptyComponent'>;

function DownloadTaskList(props: TaskListProps) {
  const styles = useStyles();
  const offset = useRef(new Animated.Value(0)).current;
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const scroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }],
    { useNativeDriver: true }), [offset]);
  return <View style={styles.list} onLayout={event => setViewport(event.nativeEvent.layout.height)}>
    <Animated.FlatList {...props} keyExtractor={task => task.id} style={styles.list}
      onScroll={scroll} scrollEventThrottle={16} onContentSizeChange={(_, height) => setContent(height)}
      contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false} />
    <ScrollIndicatorThumb viewport={viewport} content={content} offset={offset} color={styles.caption.color} />
  </View>;
}
