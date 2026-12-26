import { useThemeColor } from '../theme/store';
import { t, useLanguage } from '../i18n';
import { memo, useCallback, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useChatScroll } from './useChatScroll';
import { hasHistoryMessages, historyEndId } from '../../vendor/shared/remote-chat/historyPage';
import { isToolActivity } from '../../vendor/shared/conversation/activityGroups';
import { ChatActivityRow, ChatMessage } from './ChatMessage';
import type { Item, Turn } from './types';
import { ChatToolDetails } from './ChatToolDetails';
import { ChatWorkDrawer } from './ChatWorkDrawer';
import { ChatProcessSummary } from './ChatProcessSummary';
import { ChatProcessItems } from './ChatProcessItems';
import { ChatTurnDuration, ChatTurnSummary } from './ChatTurnSummary';
import { ChatTurnDetails } from './ChatTurnDetails';
import { ChatRequestErrorGroup } from './ChatRequestErrorGroup';
import type { AgentDocument } from '../../vendor/shared/chat/discovery/agentContext';
import { ChatWelcome } from './ChatWelcome';
import { findWorkEntry } from './turnPresentation';
import { activityTimeline, findActivityEntry, latestActivity, type TimelineEntry as Entry } from './activityTimeline';
import { useConversationEntries } from './useConversationEntries';
import { currentRunningTurn } from '../../vendor/shared/chat/runningTurn';
import { hasCompactTimelineGap } from '../../vendor/shared/chat/timelineSpacing';
import { questionMessageText } from '../../vendor/shared/remote-chat/client/asyncQuestions';
import type { ChatMessagesProps } from '../../vendor/shared/remote-chat/client/messageProps';
import { palette, useStyles } from './styles';

import { useChatDetailSelection, type ChatDetailSelection as Selection } from './useChatDetailSelection';

const PROCESS_SEPARATOR_STYLE = { height: 14 };
const RESPONSE_SEPARATOR_STYLE = { height: 12 };
const RESPONSE_TEXT_SEPARATOR_STYLE = { height: 6 };
const RESPONSE_ACTIONS_SEPARATOR_STYLE = { height: 4 };

function historyAnchorIndex([first, second, third]: Entry[]) {
  if (first?.kind !== 'work' || !first.inline || !second) return 0;
  if (!first.turn.historyStartsMidTurn || !third) return 1;
  if (second.kind === 'activities') return 2;
  // A lone tool row may also become part of the preceding disclosure.
  return second.kind === 'process' && isToolActivity(second.item) ? 2 : 1;
}

function hasReplyActions(entry: Entry) {
  if (entry.kind !== 'message' || entry.item.type !== 'agentMessage') return false;
  const running = entry.turn.status === 'inProgress' && entry.item.status !== 'completed';
  return !running && Boolean(questionMessageText(entry.item).trim());
}

function MessageSeparator({ previous, next }: { previous?: Entry; next?: Entry }) {
  const styles = useStyles();
  useLanguage();
  if (!previous) return null;
  if (next && hasCompactTimelineGap(previous, next)) {
    const processItems = [previous, next].every(entry => entry.kind === 'process' || entry.kind === 'activities');
    if (processItems) return <View style={styles.processSeparator} />;
    // The copy action already reserves a full touch target below the reply.
    if (hasReplyActions(previous)) return <View style={RESPONSE_ACTIONS_SEPARATOR_STYLE} />;
    // Text already includes its paragraph top margin; only add the remaining response spacing.
    const text = (next.kind === 'message' || next.kind === 'process') && next.item.type === 'agentMessage';
    return <View style={text ? RESPONSE_TEXT_SEPARATOR_STYLE : RESPONSE_SEPARATOR_STYLE} />;
  }
  const process = previous.kind === 'process' || previous.kind === 'activities'
    || (previous.kind === 'work' && previous.inline);
  return <View style={process ? PROCESS_SEPARATOR_STYLE : styles.messageSeparator} />;
}

type RenderUserMessage = (item: Item, turn: Turn, open: (id: string) => void) => ReactNode;

const TimelineEntry = memo(function TimelineEntry({ entry, open, onInline, processing, renderUserMessage }: {
  entry: Entry; open: (selection: Selection) => void; onInline: (turnId: string, inline: boolean) => void;
  processing?: ReactNode;
  renderUserMessage?: RenderUserMessage;
}) {
  const styles = useStyles();
  useLanguage();
  const openItem = useCallback((id: string) => {
    if (entry.kind === 'process') onInline(entry.turn.id, true);
    open({ type: 'item', id });
  }, [open, onInline, entry.kind, entry.turn.id]);
  if (entry.kind === 'duration') return <ChatTurnDuration turn={entry.turn} />;
  if (entry.kind === 'error') return <ChatRequestErrorGroup entry={entry}
    onOpen={(id, errorId) => open({ type: 'turn', id, panel: 'error', errorId })} />;
  if (entry.kind === 'summary') return <>{processing}{processing && <View style={styles.messageSeparator} />}
    <ChatTurnSummary turn={entry.turn} onOpen={(id, panel) => open({ type: 'turn', id, panel })} /></>;
  if (entry.kind === 'work') return <ChatProcessSummary entry={entry} onInline={onInline}
    onOpen={() => open({ type: 'work', id: entry.id })} />;
  if (entry.kind === 'activities') {
    const item = latestActivity(entry.items);
    return item ? <ChatActivityRow item={item} count={entry.items.length}
      running={entry.turn.status === 'inProgress'} onOpen={() => {
        onInline(entry.turn.id, true);
        open({ type: 'activities', id: entry.id });
      }} /> : null;
  }
  if (entry.item.processRef) return <ChatProcessItems item={entry.item} turn={entry.turn} />;
  if (entry.item.type === 'userMessage' && renderUserMessage) return renderUserMessage(entry.item, entry.turn, openItem);
  return <ChatMessage item={entry.item} process={entry.kind === 'process'}
    onOpen={openItem}
    running={entry.turn.status === 'inProgress' && entry.item.status !== 'completed'} />;
});

export function ChatMessages({ thread, loading, loadingMore, hasMore, loadOlder, loadNewer, showLatest, historyLoad,
  offline, processing, active = true, renderUserMessage, welcome, agent, onHistoryScroll,
  hasNewer = Boolean(showLatest) }: ChatMessagesProps & {
    processing?: ReactNode; active?: boolean; renderUserMessage?: RenderUserMessage; welcome?: ReactElement;
    agent?: AgentDocument;
  }) {
  const styles = useStyles();
  const color = useThemeColor();
  useLanguage();
  const turns = useMemo(() => (thread?.turns ?? []).map((turn) => offline && turn.status === 'inProgress'
    ? { ...turn, status: 'cached' } : turn), [thread?.turns, offline]);
  const { entries, hasObservedLiveTurn, setInline } = useConversationEntries(turns);
  const timeline = useMemo(() => activityTimeline(entries), [entries]);
  const followingEntries = useMemo(() => new Map(timeline.slice(1).map((entry, index) =>
    [timeline[index].id, entry])), [timeline]);
  const separator = useCallback(({ leadingItem }: { leadingItem?: Entry }) =>
    <MessageSeparator previous={leadingItem} next={leadingItem && followingEntries.get(leadingItem.id)} />,
  [followingEntries]);
  const runningTurn = currentRunningTurn(turns);
  const runningSummary = timeline.find(entry => entry.kind === 'summary' && entry.turn.id === runningTurn?.id);
  const { list, more, preservePosition, historyBottomSpace, initializing, onItemLayout, onFooterLayout,
    showScrollToBottom, scrollToBottom, ...scrollHandlers }
    = useChatScroll<Entry>({ hasMore, loading, loadingMore, loadOlder, loadNewer, hasNewer, showLatest, historyLoad,
      onHistoryScroll, threadId: thread?.id, historyEndId: hasNewer ? historyEndId(turns) : undefined,
      hasMessages: hasNewer && hasHistoryMessages(turns),
      latestItemId: timeline.at(-1)?.id, bottomPadding: styles.messages.padding });
  // Prepending to a partial group replaces both its work header and its first activity disclosure.
  const firstMessageIndex = historyAnchorIndex(timeline);
  // Keep live messages visible through completion, including replies that never call tools.
  const showInitialLoading = (!hasObservedLiveTurn && initializing) || (loading && !loadingMore && !entries.length);
  const showWelcome = !entries.length && !showInitialLoading && !processing;
  const [welcomeHeight, setWelcomeHeight] = useState<number>();
  const { selection, open, close } = useChatDetailSelection(active);
  // Resolve against live history so open process, plan, output and diff drawers keep receiving updates.
  const processSelection = selection?.type === 'work' || selection?.type === 'activities' ? selection : undefined;
  const findProcessEntry = processSelection?.type === 'work' ? findWorkEntry : findActivityEntry;
  const selectedEntry = processSelection ? findProcessEntry(entries, processSelection.id) : undefined;
  const selectedTool = selection?.type === 'item'
    ? thread?.turns?.flatMap((turn) => turn.items).find((item) => item.id === selection.id) : undefined;
  const selectedTurn = selection?.type === 'turn' ? thread?.turns?.find((turn) => turn.id === selection.id) : undefined;
  return <><View style={styles.fill}
    onLayout={showWelcome ? event => setWelcomeHeight(event.nativeEvent.layout.height) : undefined}>
    <FlatList ref={list} data={timeline} keyExtractor={(entry) => entry.id}
    style={showInitialLoading && styles.messageListLoading}
    pointerEvents={showInitialLoading ? 'none' : 'auto'} accessibilityElementsHidden={showInitialLoading}
    importantForAccessibility={showInitialLoading ? 'no-hide-descendants' : 'auto'}
    contentContainerStyle={showWelcome ? styles.welcomeContainer : styles.messages}
    renderItem={({ item: entry }) => <View collapsable={false} onLayout={() => onItemLayout(entry.id)}>
      <TimelineEntry entry={entry} open={open} onInline={setInline} renderUserMessage={renderUserMessage}
        processing={entry === runningSummary ? processing : undefined} />
    </View>}
    ItemSeparatorComponent={separator}
    keyboardShouldPersistTaps="handled"
    // Keep message views attached while the keyboard changes the native clipping bounds.
    removeClippedSubviews={false}
    // Android's edge stretch resamples every glyph and flashes when the list springs back.
    overScrollMode="never"
    alwaysBounceVertical
    // FlatList accounts for the list header itself, including in one-message conversations.
    maintainVisibleContentPosition={preservePosition ? { minIndexForVisible: firstMessageIndex } : undefined}
    {...scrollHandlers}
    ListHeaderComponent={<View style={(hasMore || loadingMore) && [styles.historyStatus, styles.messageHeader]}>
      {(hasMore || loadingMore) && <Pressable accessibilityRole="button" onPress={more} disabled={loadingMore}
        accessibilityState={{ disabled: Boolean(loadingMore) }}>
        <Text style={styles.subtitle}>{loadingMore ? t("client.mobile.loading") : t("client.chat.loadEarlierMessages")}</Text>
      </Pressable>}
    </View>}
    ListEmptyComponent={showWelcome ? welcome ?? <ChatWelcome agent={agent} height={welcomeHeight} /> : null}
    ListFooterComponent={showWelcome ? null : <View style={[styles.messageFooter, { paddingBottom: historyBottomSpace }]}
      onLayout={onFooterLayout}>{runningSummary ? null : processing}</View>} />
    {(showScrollToBottom || hasNewer) && !showInitialLoading && entries.length > 0 && <Pressable
      accessibilityRole="button" accessibilityLabel={t("client.chat.scrollToBottom")}
      onPress={() => { showLatest?.(); scrollToBottom(); }}
      style={({ pressed }) => [styles.scrollToBottom, pressed && styles.scrollToBottomPressed]}>
      <Ionicons name="arrow-down" size={18} color={color(palette.ink, 'ink')} />
      <Text style={styles.scrollToBottomText}>{t("client.chat.scrollToBottom")}</Text>
    </Pressable>}
    {showInitialLoading && <View style={styles.messageLoadingOverlay}>
      <ActivityIndicator size="small" accessibilityLabel={t("client.mobile.loadingChatHistory")} />
      <Text style={[styles.subtitle, styles.messageLoadingText]}>{t("client.chat.loadingChatHistory")}</Text>
    </View>}
    </View>
    {/* Android dialogs have their own window. Exclude their in-page hosts from hit testing
        so returning from a dialog cannot block the next message press. */}
    <View collapsable={false} pointerEvents={Platform.OS === 'android' ? 'none' : 'box-none'}
      style={StyleSheet.absoluteFill}>
    {selectedEntry && <ChatWorkDrawer key={processSelection?.id} entry={selectedEntry} onClose={close} />}
    {selectedTool && <ChatToolDetails key={selectedTool.id} item={selectedTool} onClose={close} />}
    {selectedTurn && selection?.type === 'turn' && <ChatTurnDetails turn={selectedTurn}
      panel={selection.panel} errorId={selection.errorId} onClose={close} />}
    </View>
  </>;
}
