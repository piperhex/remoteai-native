import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { Animated, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import type { LocatedMailSummary } from '../../vendor/shared/mailbox/client';
import { ScrollIndicatorThumb } from '../components/ScrollIndicatorThumb';
import { useMailStyles } from './styles';
import type { MailState } from './MailForms';

const PRELOAD_DISTANCE = 160;
export function MailRows({ state, active, renderRow, footer, empty }: {
  state: MailState; active: boolean; renderRow: (item: LocatedMailSummary) => ReactElement;
  footer: ReactElement; empty: ReactElement | null;
}) {
  const styles = useMailStyles();
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const offset = useRef(new Animated.Value(0)).current;
  const position = useRef(0);
  const requested = useRef('');
  const { next, messages, busy, error, more } = state;
  const fetchNearEnd = useCallback(() => {
    if (!active || !viewport || !content || !next || busy || error) return;
    if (content - position.current - viewport > PRELOAD_DISTANCE) return;
    const page = messages.length + '/' + next;
    if (requested.current === page) return;
    requested.current = page;
    void more();
  }, [active, busy, content, error, messages.length, more, next, viewport]);
  useEffect(() => {
    if (!next) requested.current = '';
    fetchNearEnd();
  }, [fetchNearEnd, next]);
  const scroll = Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }], {
    useNativeDriver: true,
    listener: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      position.current = event.nativeEvent.contentOffset.y;
      fetchNearEnd();
    },
  });
  return <View style={styles.listViewport} onLayout={event => setViewport(event.nativeEvent.layout.height)}>
    <Animated.FlatList data={messages} keyExtractor={item => item.key} renderItem={({ item }) => renderRow(item)}
      showsVerticalScrollIndicator={false} onScroll={scroll} scrollEventThrottle={16}
      onContentSizeChange={(_, height) => setContent(height)} keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag" initialNumToRender={14} windowSize={7}
      ListEmptyComponent={empty} ListFooterComponent={footer} />
    <ScrollIndicatorThumb viewport={viewport} content={content} offset={offset} color={styles.thumb.color} />
  </View>;
}
