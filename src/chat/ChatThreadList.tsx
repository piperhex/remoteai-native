import { displayText } from '../i18n/index';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { useThemeColor } from '../theme/store';
import { t, useLanguage } from '../i18n';
import { ActivityIndicator, Pressable, SectionList, Text, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import type { ChatProject, ChatState, Thread } from './types';
import { threadPresentation } from '../../vendor/shared/remote-chat/sidebar';
import { hasProjectPath } from '../../vendor/shared/chat/projectPaths';
import { useThreadGroups } from '../../vendor/shared/remote-chat/client/useThreadGroups';
import { useThreadListScroll } from './useThreadListScroll';
import type { ChatController } from './controller';
import { palette, useStyles } from './styles';
import { THREAD_LONG_PRESS_MS } from '../../vendor/shared/remote-chat/client/threadActions';
import { useGrouping } from '../../vendor/shared/chat/groups/context';
import { NativeGroupIcon } from './groups/GroupChoice';
import { useCliSidebar } from '../../vendor/shared/cli-gui/useCliSidebar';
import { useCliGui } from '../../vendor/shared/cli-gui/context';
import { DirectoryMore, CliDirectoryMore } from './DirectoryMore';
import { previewGap, useProjectPages } from '../../vendor/shared/chat/directory/useProjectPages';
import { PROJECT_ROW_HEIGHT, useProjectViewport } from './useProjectViewport';

interface Props {
  state: ChatState; newChat: (project?: ChatProject) => void; select: (thread: Thread) => void;
  controller: ChatController;
  bottomInset: number;
  openActions: (thread: Thread) => void;
  openProjectActions: (project: ChatProject) => void;
}

const LIST_BOTTOM_SPACING = 16;
const MAX_INDENT_DEPTH = 6;
const LEVEL_INDENT = 12;

export function ChatThreadList({ state, newChat, select, controller, bottomInset,
  openActions, openProjectActions }: Props) {
  const styles = useStyles();
  const listStyles = useListStyles();
  const color = useThemeColor();
  const grouping = useGrouping();
  const cli = useCliGui();
  const sidebar = useCliSidebar({ threads: state.threads, archived: state.archived });
  const selected = sidebar.selected ?? state.selected;
  useLanguage();
  const pages = useProjectPages({ ready: state.ready && !state.listRefreshing, archived: state.archived,
    projects: state.sidebar.projects, sending: state.sending,
    load: controller.loadProjects, compact: true, relay: state.mode === 'relay' });
  const { groups, toggle, toggleCollapse } = useThreadGroups({ ...state, threads: sidebar.threads, selected },
    sidebar.hasMore, pages.entries);
  const viewport = useProjectViewport(groups, pages);
  const layoutKey = JSON.stringify(groups.map(group => [group.id, group.data.length, group.canToggle]));
  const pagination = useThreadListScroll(state, controller, layoutKey);
  const ready = state.ready;
  return (
    <SectionList style={styles.fill} ref={list => { viewport.list.current = list; }} sections={groups.map(group =>
      ({ ...group, key: group.id,
        contentIndent: Math.min(group.depth, MAX_INDENT_DEPTH) * LEVEL_INDENT,
        label: group.kind === 'group' || group.cwd
        ? group.label : t(group.id === 'ungrouped' ? 'client.groups.ungrouped' : 'client.chat.recent') }))}
      keyExtractor={(thread) => thread.id}
      contentContainerStyle={[listStyles.content, { paddingBottom: bottomInset + LIST_BOTTOM_SPACING }]}
      stickySectionHeadersEnabled={false} keyboardShouldPersistTaps="handled"
      refreshing={Boolean(state.listRefreshing)} onRefresh={() => { void controller.list(); void cli?.controller.refresh(); }}
      onLayout={event => {
        viewport.height.current = event.nativeEvent.layout.height;
        pagination.onLayout(event);
      }} onContentSizeChange={pagination.onContentSizeChange}
      onViewableItemsChanged={viewport.onViewableItemsChanged}
      onScroll={pagination.onScroll} onScrollBeginDrag={pagination.onScrollBeginDrag} scrollEventThrottle={16}
      renderSectionHeader={({ section }) => <View style={[styles.row,
        { paddingLeft: Math.min(section.depth, MAX_INDENT_DEPTH) * LEVEL_INDENT }]}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: !section.collapsed }}
          accessibilityLabel={section.kind === 'group'
            ? t(section.collapsed ? 'client.groups.expand' : 'client.groups.collapse', { name: section.label })
            : `${section.collapsed ? t("client.chat.expandProject") : t("client.chat.collapseProject")}：${section.label}`}
          accessibilityHint={section.cwd ? t('client.projectActions.longPressHint') : undefined}
          delayLongPress={THREAD_LONG_PRESS_MS}
          onLongPress={section.kind === 'group' ? grouping?.openManager
            : section.cwd ? () => openProjectActions(section) : undefined}
          accessibilityActions={section.kind === 'group' || section.cwd ? [{ name: 'longpress',
            label: section.kind === 'group' ? t('client.groups.manage')
              : t('client.conversation.manageProject', { value1: section.label }) }] : undefined}
          onAccessibilityAction={event => {
            if (event.nativeEvent.actionName !== 'longpress') return;
            if (section.kind === 'group') grouping?.openManager();
            else if (section.cwd) openProjectActions(section);
          }}
          style={[listStyles.projectToggle, styles.fill]} onPress={() => toggleCollapse(section.id)}>
          <Feather name={section.collapsed ? 'chevron-right' : 'chevron-down'} size={14} color={color(palette.muted, 'muted')} />
          {section.kind === 'group' && <NativeGroupIcon icon={section.icon} size={16} />}
          <Text numberOfLines={1} style={[listStyles.project, styles.fill]}>{section.label}</Text>
          {hasProjectPath(state.sidebar.pinnedProjects, section.cwd) && <Feather name="bookmark" size={12}
            accessibilityLabel={t('client.workspaceActions.pinned')} color={color(palette.muted, 'muted')} />}
        </Pressable>
        {!!section.cwd && <Pressable accessibilityRole="button" accessibilityLabel={t("client.chat.startAChatIn", { value1: section.label })}
          disabled={state.sending} style={[listStyles.add, state.sending && styles.disabled]}
          onPress={() => newChat(section)}><Text style={listStyles.plus}>＋</Text></Pressable>}
      </View>}
      renderSectionFooter={({ section }) => <>
      {!section.collapsed && <>
        {pages.failed.has(section.id) && previewGap(pages.entries.get(section.id)) > 0
          ? <Pressable accessibilityRole="button" disabled={!pages.enabled || pages.busy.has(section.id)}
            style={[listStyles.more, { marginLeft: section.contentIndent }]}
            onPress={() => void pages.retry(section.id)}>
            <Text style={styles.subtitle}>{t('client.chat.couldNotLoadSelectToRetry')}</Text>
          </Pressable>
          : Array.from({ length: previewGap(pages.entries.get(section.id)) }, (_, index) =>
          <View key={index} accessible={false} style={{ height: PROJECT_ROW_HEIGHT, justifyContent: 'center',
            paddingLeft: section.contentIndent + 10 }}>
            <View style={{ backgroundColor: color(palette.muted, 'muted'), opacity: 0.12, height: 9,
              borderRadius: 5, width: index % 2 ? '72%' : '58%' }} />
          </View>)}
        {section.expanded && <>
        <DirectoryMore visible={ready && pages.canPage(section.id)} busy={pages.busy.has(section.id)}
          style={[listStyles.more, { marginLeft: section.contentIndent }]} load={() => pages.more(section.id)} />
        <DirectoryMore visible={Boolean(!state.projectDirectory && state.directorySync && ready
          && section.kind === 'group'
          && state.groupCursors?.[section.id.slice(6)] !== null)} busy={state.groupLoading?.[section.id.slice(6)]}
          style={[listStyles.more, { marginLeft: section.contentIndent }]}
          load={() => controller.loadGroup(section.id.slice(6), Boolean(state.groupCursors?.[section.id.slice(6)]))} />
        <CliDirectoryMore threads={section.data} style={[listStyles.more, { marginLeft: section.contentIndent }]} />
        </>}
      </>}
      {section.canToggle ? <Pressable accessibilityRole="button"
        accessibilityLabel={`${section.expanded ? t("client.chat.collapse") : t("client.chat.showMore.83ad87")}：${section.label}`}
        accessibilityState={{ expanded: section.expanded }}
        style={[listStyles.more, { marginLeft: section.contentIndent }]} onPress={() => {
          if (section.expanded && state.projectDirectory) viewport.beforeCollapse(section.id);
          toggle(section.id);
          if (!section.expanded) pages.expand(section.id);
          if (!state.projectDirectory && !section.expanded && section.kind === 'group'
            && state.groupCursors?.[section.id.slice(6)] === undefined) {
            void controller.loadGroup(section.id.slice(6));
          }
        }}>
        <Text style={styles.subtitle}>{section.expanded ? t("client.chat.collapse") : t("client.chat.showMore.83ad87")}</Text>
      </Pressable> : null}</>}
      renderItem={({ item, section }) => {
        const view = threadPresentation(item, state.sidebar, displayText);
        return <Pressable accessibilityRole="button" accessibilityLabel={view.title}
          accessibilityHint={t("client.mobile.longPressToManageConversation")} delayLongPress={THREAD_LONG_PRESS_MS}
          onLongPress={() => openActions(item)}
          onPointerDown={event => { if (event.nativeEvent.button === 2) openActions(item); }}
          accessibilityActions={[{ name: 'longpress', label: t("client.threadActions.chatActions") }]}
          onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'longpress') openActions(item); }}
          accessibilityState={{ selected: selected?.id === item.id }}
          disabled={(!ready && !state.cachedThreadIds?.includes(item.id)) || state.sending || cli?.state.busy}
          style={[listStyles.thread, { marginLeft: section.contentIndent },
            selected?.id === item.id && listStyles.selected]}
          onPress={() => select(item)}>
          <Text numberOfLines={1} style={listStyles.title}>{view.title}</Text>
          <View style={listStyles.status}>
            {ready && view.running ? <ActivityIndicator size="small" color={color(palette.muted, 'muted')} accessibilityLabel={t("client.chat.replying")} />
              : view.unread && <View accessible accessibilityLabel={t("client.chat.unreadReply")} style={listStyles.dot} />}
          </View>
        </Pressable>;
      }}
      ListEmptyComponent={<View style={styles.empty}><Text style={styles.subtitle}>
        {ready ? t("client.chat.noChatsYet") : t("client.chat.connectToYourComputerToViewChats")}</Text></View>}
      ListFooterComponent={state.cursor ? <View style={listStyles.pagination}>
        {pagination.loadingMore && <View style={styles.row}>
          <ActivityIndicator size="small" color={color(palette.muted, 'muted')} />
          <Text accessibilityRole="text" accessibilityLiveRegion="polite" style={styles.subtitle}>{t("client.projectBrowser.loading")}</Text>
        </View>}
        {pagination.failed && <Pressable accessibilityRole="button" style={styles.button}
          disabled={state.loading || !ready} onPress={pagination.retry}>
          <Text style={styles.buttonText}>{t("client.chat.couldNotLoadSelectToRetry")}</Text>
        </Pressable>}
      </View> : null} />
  );
}

const useListStyles = createThemedStyles((color) => ({
  content: { paddingHorizontal: 14 },
  pagination: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  project: { ...textMetrics(12, 18), color: color(palette.muted, 'muted'), fontWeight: '600' },
  projectToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 10 },
  add: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  plus: { color: color(palette.muted, 'muted'), fontSize: 22 },
  thread: { minHeight: PROJECT_ROW_HEIGHT, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center',
    gap: 10, borderRadius: 10 },
  selected: { backgroundColor: color('#e6f8f1', 'canvas') },
  title: { flex: 1, color: color(palette.ink, 'ink'), ...textMetrics(14, 22) },
  status: { width: 18, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: color('#a7b1ab', 'elevated') },
  more: { paddingHorizontal: 10, minHeight: 40, justifyContent: 'center' },
}));
