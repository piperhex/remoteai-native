import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Animated, View, type NativeScrollEvent, type NativeSyntheticEvent, type ViewToken } from 'react-native';
import { useCommittedCallback } from '../../vendor/shared/chat/useCommittedCallback';
import { MailPagingPace } from '../../vendor/shared/mailbox/pagingDistance';
import type { LocatedMailSummary } from '../../vendor/shared/mailbox/client';
import { ScrollIndicatorThumb } from '../components/ScrollIndicatorThumb';
import { useMailStyles } from './styles';
import { useMailPosition, type MailPositions } from './useMailPosition';
import type { MailState } from './MailForms';

const PRELOAD_ROWS = 2;
const KEEP_VISIBLE = { minIndexForVisible: 0, autoscrollToTopThreshold: 0 };
type PagingState = Pick<MailState, 'messages' | 'busy' | 'error' | 'next' | 'more' | 'setVisibleRange'>;
type VisibleRows = { viewableItems: ViewToken<LocatedMailSummary>[] };
export function MailRows({ state, active, renderRow, footer, empty, readerKey, positions, scope }: {
  state: PagingState; active: boolean; renderRow: (item: LocatedMailSummary) => ReactElement;
  footer: ReactElement; empty: ReactElement | null;
  readerKey?: string; positions?: MailPositions; scope?: string;
}) {
  const styles = useMailStyles();
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const offset = useRef(new Animated.Value(0)).current;
  const { next, messages, busy, error, more, setVisibleRange } = state;
  const position = useMailPosition(messages, active, { readerKey, positions, scope });
  const { alignEnd } = position;
  useLayoutEffect(() => alignEnd(viewport, content), [alignEnd, viewport, content]);
  const [pace] = useState(() => new MailPagingPace());
  const range = useRef({ first: 0, end: 0 });
  const pending = useRef(false);
  const canPage = active && !!next && !busy && !error;
  const loadMore = useCommittedCallback(async () => {
    if (!canPage || pending.current || position.target.current) return;
    pending.current = true;
    const started = performance.now();
    try {
      if (await more()) pace.loaded(performance.now() - started);
    } finally { pending.current = false; }
  });
  const fillShortList = useCommittedCallback(() => {
    const { end } = range.current;
    if (!messages.length || (end > 0 && messages.length - end <= PRELOAD_ROWS)) void loadMore();
  });
  const onViewableItemsChanged = useCommittedCallback(({ viewableItems }: VisibleRows) => {
    const first = viewableItems[0]?.index ?? 0;
    const end = (viewableItems[viewableItems.length - 1]?.index ?? -1) + 1;
    range.current = { first, end };
    if (position.observe(viewableItems)) {
      setVisibleRange(first, end);
      fillShortList();
    }
  });
  useLayoutEffect(() => {
    if (!active) return;
    if (!position.target.current) setVisibleRange(range.current.first, range.current.end);
    return () => { pace.reset(); setVisibleRange(0, 0); };
  }, [active, pace, setVisibleRange, position.target]);
  useEffect(fillShortList, [canPage, next, messages.length, fillShortList]);
  const onScroll = useCommittedCallback(({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!active) return;
    const { contentOffset: { y }, contentSize, layoutMeasurement: { height } } = nativeEvent;
    alignEnd(height, contentSize.height, y);
    if (position.target.current) return;
    pace.scroll(y, performance.now());
    if (height > 0 && y > 0 && contentSize.height - y - height <= pace.distance(height)) void loadMore();
  });
  const scroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }], {
    useNativeDriver: true, listener: onScroll,
  }), [offset, onScroll]);
  // A nonzero initialScrollIndex skips the first cell that FlatList needs for visibility callbacks.
  // Release the starting index after the initial jump so visible history and previews keep updating.
  const initialIndex = content > 0 ? undefined : position.initialScrollIndex;
  return <View style={styles.listViewport} onLayout={event => setViewport(event.nativeEvent.layout.height)}>
    <Animated.FlatList ref={position.list} data={messages} keyExtractor={item => item.key}
      renderItem={({ item }) => renderRow(item)} initialScrollIndex={initialIndex}
      onScrollToIndexFailed={position.failed} onScrollBeginDrag={position.cancel}
      showsVerticalScrollIndicator={false} onScroll={scroll} scrollEventThrottle={16}
      onEndReached={canPage ? loadMore : undefined} onEndReachedThreshold={0.25}
      maintainVisibleContentPosition={KEEP_VISIBLE}
      onViewableItemsChanged={onViewableItemsChanged}
      onContentSizeChange={(_, height) => setContent(height)} keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag" initialNumToRender={14} windowSize={7}
      ListEmptyComponent={empty} ListFooterComponent={footer} />
    <ScrollIndicatorThumb viewport={viewport} content={content} offset={offset} color={styles.thumb.color} />
  </View>;
}
