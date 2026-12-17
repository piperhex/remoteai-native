import { useCallback, useEffect, useRef, useState } from 'react';
import type { FlatList, LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ViewToken } from 'react-native';
import type { ChatMessagesProps } from '../../vendor/shared/remote-chat/client/messageProps';
import { isNearHistoryEnd, isNearHistoryStart, shouldFollowScroll, shouldShowScrollToBottom }
  from '../../vendor/shared/chat/scrollPosition';
import { useHistoryContinuation } from '../../vendor/shared/chat/useHistoryContinuation';
import { useForwardHistory } from './useForwardHistory';
import type { Item } from './types';
import { useNativeChatScroll } from './useNativeChatScroll';
import { useHistoryPull } from './useHistoryPull';

const SCROLL_EDGE_DISTANCE = 100;
const SCROLL_OFFSET_TOLERANCE = 1;
const INITIAL_SCROLL_EVENT_THROTTLE_MS = 16;
const SCROLL_EVENT_THROTTLE_MS = 100;
// React Native rounds both the top and bottom of partially visible cells down to whole layout pixels.
const VIEWABILITY_ROUNDING_TOLERANCE = 2;
const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 0 };
type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;
type Options = Pick<ChatMessagesProps, 'hasMore' | 'loading' | 'loadingMore' | 'loadOlder' | 'historyLoad'
  | 'loadNewer' | 'hasNewer' | 'showLatest'>
  & { threadId?: string; latestItemId?: string; historyEndId?: string; bottomPadding: number };

export function useChatScroll<Entry extends { id: string } = Item>(
  { hasMore, loading, loadingMore, loadOlder, historyLoad, threadId, latestItemId, bottomPadding,
    loadNewer, hasNewer, showLatest, historyEndId }: Options,
) {
  const list = useRef<FlatList<Entry>>(null);
  const nativeScroll = useNativeChatScroll(list, SCROLL_EDGE_DISTANCE);
  const following = useRef(true);
  const scrolling = useRef(false);
  const loadingOlder = useRef(false);
  const position = useRef(0);
  const nativePosition = useRef(0);
  const contentHeight = useRef(0);
  const historyAnchor = useRef({ height: 0, offset: 0 });
  const viewportHeight = useRef(0);
  const followFrame = useRef<ReturnType<typeof requestAnimationFrame> | undefined>(undefined);
  const presentFrame = useRef<ReturnType<typeof requestAnimationFrame> | undefined>(undefined);
  const latest = useRef(latestItemId);
  latest.current = latestItemId;
  const startedWithItems = useRef(Boolean(latestItemId));
  const initialHistoryPending = useRef(false);
  initialHistoryPending.current = !startedWithItems.current && Boolean(loading);
  const measuredItems = useRef(new Set<string>());
  const visibleItems = useRef(new Set<string>());
  const footerHeight = useRef(0);
  const presented = useRef(false);
  const [initialPositionReady, setInitialPositionReady] = useState(false);
  const [preservePosition, setPreservePosition] = useState(false);
  const [historyBottomSpace, setHistoryBottomSpace] = useState(0);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const updateScrollButton = () => setShowScrollToBottom(shouldShowScrollToBottom({
    contentHeight: contentHeight.current, viewportHeight: viewportHeight.current, offset: nativePosition.current,
  }));
  const newer = useForwardHistory({
    threadId, latestItemId, historyEndId, hasNewer, loadNewer, loading: Boolean(loading || loadingMore),
    nearEnd: () => isNearHistoryEnd({ viewportHeight: viewportHeight.current,
      contentHeight: contentHeight.current, offset: nativePosition.current }),
    fits: () => viewportHeight.current > 0 && contentHeight.current > 0
      && contentHeight.current <= viewportHeight.current + SCROLL_OFFSET_TOLERANCE,
    tailVisible: () => Boolean(latestItemId && visibleItems.current.has(latestItemId)),
    pause: () => {
      following.current = false;
      nativeScroll.setFollowing(false);
      setPreservePosition(true);
      setHistoryBottomSpace(0);
    },
    resume: () => {
      following.current = true;
      nativeScroll.setFollowing(true);
      setPreservePosition(false);
      showLatest?.();
    },
  });
  const { checkShortPage } = newer;
  const presentLatest = useCallback(() => {
    if (presented.current || presentFrame.current !== undefined) return;
    // Reveal after native cells and the bottom position agree, never at an estimated virtualization spacer.
    presentFrame.current = requestAnimationFrame(() => {
      presentFrame.current = undefined;
      const offset = Math.max(0, contentHeight.current - viewportHeight.current);
      const tailMeasured = latest.current && measuredItems.current.has(latest.current)
        && visibleItems.current.has(latest.current);
      const footerFillsViewport = footerHeight.current > 0
        && footerHeight.current + bottomPadding + VIEWABILITY_ROUNDING_TOLERANCE >= viewportHeight.current;
      if (!latest.current || initialHistoryPending.current || (!tailMeasured && !footerFillsViewport)
        || viewportHeight.current <= 0
        || Math.abs(nativePosition.current - offset) > SCROLL_OFFSET_TOLERANCE) return;
      presented.current = true;
      setInitialPositionReady(true);
    });
  }, [bottomPadding]);
  useEffect(() => { presentLatest(); }, [loading, latestItemId, presentLatest]);
  const onItemLayout = useCallback((id: string) => {
    if (presented.current) return;
    measuredItems.current.add(id);
    presentLatest();
  }, [presentLatest]);
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: ViewToken<Entry>[] }) => {
    visibleItems.current = new Set(viewableItems.filter((token) => token.isViewable).map((token) => token.item.id));
    checkShortPage();
    presentLatest();
  }, [presentLatest, checkShortPage]);
  const onFooterLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    footerHeight.current = layout.height;
    presentLatest();
  };
  const followLatest = () => {
    if (followFrame.current !== undefined) cancelAnimationFrame(followFrame.current);
    if (nativeScroll.attached.current) return;
    // Coalesce native layout and content updates, using the final viewport instead of overscrolling.
    followFrame.current = requestAnimationFrame(() => {
      followFrame.current = undefined;
      if (nativeScroll.attached.current) return;
      if (!following.current || scrolling.current || viewportHeight.current <= 0) return;
      const offset = Math.max(0, contentHeight.current - viewportHeight.current);
      if (Math.abs(offset - position.current) <= SCROLL_OFFSET_TOLERANCE || !list.current) return;
      list.current.scrollToOffset({ offset, animated: false });
      position.current = offset;
    });
  };
  useEffect(() => () => {
    if (followFrame.current !== undefined) cancelAnimationFrame(followFrame.current);
    if (presentFrame.current !== undefined) cancelAnimationFrame(presentFrame.current);
  }, []);
  const updateFollowing = ({ nativeEvent }: ScrollEvent) => {
    if (loadingOlder.current || loadingMore || newer.pageChanged()) return;
    const movement = nativeEvent.contentOffset.y - nativePosition.current;
    // Drag/momentum completion can repeat the last offset; keep the reader's existing intent.
    if (movement === 0) return;
    const paused = !following.current;
    following.current = !hasNewer && shouldFollowScroll({ contentHeight: nativeEvent.contentSize.height,
      viewportHeight: nativeEvent.layoutMeasurement.height, offset: nativeEvent.contentOffset.y, movement });
    if (paused && following.current && !newer.resume()) showLatest?.();
    setPreservePosition(!following.current);
  };
  const scrollToBottom = () => {
    newer.reset();
    following.current = true;
    nativeScroll.setFollowing(true);
    scrolling.current = false;
    setPreservePosition(false);
    setHistoryBottomSpace(0);
    setShowScrollToBottom(false);
    followLatest();
  };
  const more = async () => {
    if (!hasMore || loading || loadingOlder.current || loadingMore || !loadOlder) return;
    newer.cancel();
    loadingOlder.current = true;
    continueHistory();
    historyAnchor.current = { height: Math.max(contentHeight.current, viewportHeight.current), offset: position.current };
    if (latest.current) {
      following.current = false;
      nativeScroll.setFollowing(false);
      setPreservePosition(true);
      // Native scroll offsets are clamped to the content height; retain a short conversation's empty tail.
      setHistoryBottomSpace((space) => Math.max(space, viewportHeight.current - contentHeight.current + space));
    }
    try { await loadOlder(); }
    finally { loadingOlder.current = false; nativeScroll.finishLoadingOlder(); }
  };
  const continueHistory = useHistoryContinuation({
    threadId, result: historyLoad, hasMore, loading: Boolean(loading || loadingMore), loadOlder: () => { void more(); },
    nearTop: () => isNearHistoryStart({ viewportHeight: viewportHeight.current,
      // Android can drop the offset event after preserving a row. Account for the added content as well.
      offset: Math.max(nativePosition.current,
        historyAnchor.current.offset + contentHeight.current - historyAnchor.current.height) }),
  });
  const finishScroll = (event: ScrollEvent) => {
    const top = event.nativeEvent.contentOffset.y;
    const movement = top - position.current;
    updateFollowing(event);
    scrolling.current = false;
    // The last onScroll event can be throttled; drag/momentum completion carries the actual final position.
    updatePosition(event);
    // Android cancels JS touches when native scrolling takes over, even for a pull at offset zero.
    // The final scroll event may also be throttled; use drag/momentum completion as the fallback.
    if (movement <= 0 && isNearHistoryStart({ offset: top, viewportHeight: viewportHeight.current })) void more();
    else if (movement >= 0) newer.request();
  };
  const onScroll = (event: ScrollEvent) => {
    const top = event.nativeEvent.contentOffset.y;
    const movement = top - position.current;
    // Image loads and keyboard resizing also emit scroll events; only a drag changes follow intent.
    if (scrolling.current) {
      updateFollowing(event);
      if (movement < 0) {
        newer.cancel();
        if (isNearHistoryStart({ offset: top, viewportHeight: event.nativeEvent.layoutMeasurement.height })) void more();
      }
    }
    updatePosition(event);
    if (scrolling.current && movement > 0) newer.request();
  };
  const updatePosition = ({ nativeEvent }: ScrollEvent) => {
    position.current = nativePosition.current = nativeEvent.contentOffset.y;
    contentHeight.current = nativeEvent.contentSize.height;
    viewportHeight.current = nativeEvent.layoutMeasurement.height;
    updateScrollButton();
    presentLatest();
  };
  const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    nativeScroll.attach();
    if (viewportHeight.current === layout.height) return;
    viewportHeight.current = layout.height;
    if (following.current) setShowScrollToBottom(false);
    else updateScrollButton();
    followLatest();
    presentLatest();
  };
  const onContentSizeChange = (_width: number, height: number) => {
    nativeScroll.attach();
    if (contentHeight.current === height) return;
    contentHeight.current = height;
    checkShortPage();
    // Following will adjust the native offset; avoid comparing the new height with the previous position.
    if (following.current) setShowScrollToBottom(false);
    else updateScrollButton();
    followLatest();
    presentLatest();
  };
  const beginDrag = () => { newer.beginDrag(); scrolling.current = true; };
  const pull = useHistoryPull(() => position.current <= SCROLL_OFFSET_TOLERANCE, more,
    () => Boolean(hasNewer && newer.nearEnd()), newer.request);
  return { ...pull, list, more, preservePosition: nativeScroll.available || preservePosition, historyBottomSpace,
    initializing: Boolean(latestItemId) && !initialPositionReady,
    // Native bottom following can move twice in one batch; throttling can drop the final offset forever.
    scrollEventThrottle: initialPositionReady ? SCROLL_EVENT_THROTTLE_MS : INITIAL_SCROLL_EVENT_THROTTLE_MS,
    showScrollToBottom, scrollToBottom, onItemLayout, onFooterLayout, onLayout, onContentSizeChange, onScroll,
    onViewableItemsChanged, viewabilityConfig: VIEWABILITY_CONFIG,
    onScrollBeginDrag: beginDrag, onScrollEndDrag: finishScroll,
    onMomentumScrollBegin: () => { scrolling.current = true; }, onMomentumScrollEnd: finishScroll };
}
