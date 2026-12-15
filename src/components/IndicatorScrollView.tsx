import { useRef, useState, type ReactNode } from 'react';
import { Animated, ScrollView, StyleSheet, View, type ColorValue } from 'react-native';
import { useSheetScrollGesture } from './SheetScrollGesture';
import { ScrollIndicatorThumb } from './ScrollIndicatorThumb';

export function IndicatorScrollView({ children, label, thumbColor, fill = false }: {
  children: ReactNode; label: string; thumbColor: ColorValue; fill?: boolean;
}) {
  const scroll = useRef<ScrollView>(null);
  const gesture = useSheetScrollGesture({}, () => scroll.current);
  const offset = useRef(new Animated.Value(0)).current;
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }],
    { useNativeDriver: true, listener: gesture.onScroll });
  return <View style={[styles.viewport, fill && styles.fill]} onLayout={event => setViewport(event.nativeEvent.layout.height)}>
    <Animated.ScrollView ref={scroll} {...gesture} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      accessibilityLabel={label} contentContainerStyle={styles.content}
      onContentSizeChange={(_, height) => setContent(height)} onScroll={onScroll} scrollEventThrottle={16}>
      {children}
    </Animated.ScrollView>
    <ScrollIndicatorThumb viewport={viewport} content={content} offset={offset} color={thumbColor} />
  </View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1, borderRadius: 0 },
  viewport: { flexShrink: 1, overflow: 'hidden', borderRadius: 10 },
  content: { paddingVertical: 4 },
});
