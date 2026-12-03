import { useRef, useState, type ReactNode } from 'react';
import { Animated, ScrollView, StyleSheet, View, type ColorValue } from 'react-native';
import { useSheetScrollGesture } from './SheetScrollGesture';

const THUMB_WIDTH = 4;
const THUMB_INSET = 2;
const MIN_THUMB_HEIGHT = 36;

export function IndicatorScrollView({ children, label, thumbColor }: {
  children: ReactNode; label: string; thumbColor: ColorValue;
}) {
  const scroll = useRef<ScrollView>(null);
  const gesture = useSheetScrollGesture({}, () => scroll.current);
  const offset = useRef(new Animated.Value(0)).current;
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }],
    { useNativeDriver: true, listener: gesture.onScroll });
  const track = viewport - THUMB_INSET * 2;
  const overflow = content - viewport;
  const thumb = Math.min(track, Math.max(MIN_THUMB_HEIGHT, track * viewport / (content || 1)));
  return <View style={styles.viewport} onLayout={event => setViewport(event.nativeEvent.layout.height)}>
    <Animated.ScrollView ref={scroll} {...gesture} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      accessibilityLabel={label} contentContainerStyle={styles.content}
      onContentSizeChange={(_, height) => setContent(height)} onScroll={onScroll} scrollEventThrottle={16}>
      {children}
    </Animated.ScrollView>
    {overflow > 0 && track > 0 && <Animated.View pointerEvents="none" accessible={false}
      importantForAccessibility="no-hide-descendants" style={[styles.thumb, { backgroundColor: thumbColor, height: thumb,
        transform: [{ translateY: offset.interpolate({
          inputRange: [0, overflow], outputRange: [0, track - thumb], extrapolate: 'clamp',
        }) }] }]} />}
  </View>;
}

const styles = StyleSheet.create({
  viewport: { flexShrink: 1, overflow: 'hidden', borderRadius: 10 },
  content: { paddingVertical: 4 },
  thumb: { position: 'absolute', top: THUMB_INSET, right: THUMB_INSET, width: THUMB_WIDTH,
    borderRadius: THUMB_WIDTH / 2, opacity: 0.35 },
});
