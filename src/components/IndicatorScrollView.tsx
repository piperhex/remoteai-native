import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { Animated, ScrollView, StyleSheet, View, type ColorValue, type ScrollViewProps } from 'react-native';
import { useSheetScrollGesture } from './SheetScrollGesture';
import { ScrollIndicatorThumb } from './ScrollIndicatorThumb';

export function IndicatorScrollView({ children, label, thumbColor, fill = false, nestedScrollEnabled,
  scrollRef, onScroll, refreshControl, onContentSizeChange, contentContainerStyle }: {
  children: ReactNode; label: string; thumbColor: ColorValue; fill?: boolean; nestedScrollEnabled?: boolean;
  scrollRef?: RefObject<ScrollView | null>; onScroll?: ScrollViewProps['onScroll'];
  refreshControl?: ScrollViewProps['refreshControl'];
  onContentSizeChange?: ScrollViewProps['onContentSizeChange'];
  contentContainerStyle?: ScrollViewProps['contentContainerStyle'];
}) {
  const inner = useRef<ScrollView>(null);
  const scroll = scrollRef ?? inner;
  const gesture = useSheetScrollGesture({ onScroll }, () => scroll.current);
  const offset = useRef(new Animated.Value(0)).current;
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const animate = Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }],
    { useNativeDriver: true, listener: gesture.onScroll });
  return <View style={[styles.viewport, fill && styles.fill]}
    onLayout={event => setViewport(event.nativeEvent.layout.height)}>
    <Animated.ScrollView ref={scroll} {...gesture} showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      refreshControl={refreshControl} nestedScrollEnabled={nestedScrollEnabled}
      accessibilityLabel={label} contentContainerStyle={[styles.content, contentContainerStyle]}
      onContentSizeChange={(width, height) => {
        setContent(height);
        onContentSizeChange?.(width, height);
      }} onScroll={animate} scrollEventThrottle={16}>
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
