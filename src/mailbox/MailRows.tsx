import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Animated, View, type ViewToken } from 'react-native';
import type { LocatedMailSummary } from '../../vendor/shared/mailbox/client';
import { ScrollIndicatorThumb } from '../components/ScrollIndicatorThumb';
import { useMailStyles } from './styles';
import type { MailState } from './MailForms';

const PRELOAD_ROWS = 2;
const END_REACHED_VIEWPORT_FRACTION = 0.25;
type PagingState = Pick<MailState, 'messages' | 'busy' | 'error' | 'next' | 'more'>;
type VisibleRows = { viewableItems: ViewToken<LocatedMailSummary>[] };
export function MailRows({ state, active, renderRow, footer, empty }: {
  state: PagingState; active: boolean; renderRow: (item: LocatedMailSummary) => ReactElement;
  footer: ReactElement; empty: ReactElement | null;
}) {
  const styles = useMailStyles();
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const offset = useRef(new Animated.Value(0)).current;
  const [lastVisibleIndex, setLastVisibleIndex] = useState(-1);
  const { next, messages, busy, error, more } = state;
  const onViewableItemsChanged = useCallback(({ viewableItems }: VisibleRows) => {
    const last = viewableItems[viewableItems.length - 1];
    setLastVisibleIndex(last?.index ?? -1);
  }, []);
  const nearEnd = messages.length === 0 ||
    (lastVisibleIndex >= 0 && messages.length - 1 - lastVisibleIndex <= PRELOAD_ROWS);
  useEffect(() => {
    if (active && nearEnd && next && !busy && !error) void more();
  }, [active, nearEnd, next, messages.length, busy, error, more]);
  const scroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }], {
    useNativeDriver: true,
  }), [offset]);
  return <View style={styles.listViewport} onLayout={event => setViewport(event.nativeEvent.layout.height)}>
    <Animated.FlatList data={messages} keyExtractor={item => item.key} renderItem={({ item }) => renderRow(item)}
      showsVerticalScrollIndicator={false} onScroll={scroll} scrollEventThrottle={16}
      onEndReached={active && next && !busy && !error ? more : undefined}
      onEndReachedThreshold={END_REACHED_VIEWPORT_FRACTION}
      onViewableItemsChanged={onViewableItemsChanged}
      onContentSizeChange={(_, height) => setContent(height)} keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag" initialNumToRender={14} windowSize={7}
      ListEmptyComponent={empty} ListFooterComponent={footer} />
    <ScrollIndicatorThumb viewport={viewport} content={content} offset={offset} color={styles.thumb.color} />
  </View>;
}
