import { Animated, StyleSheet, type ColorValue } from 'react-native';

const INSET = 2;
const MIN_HEIGHT = 36;
export function ScrollIndicatorThumb({ viewport, content, offset, color }: {
  viewport: number; content: number; offset: Animated.Value; color: ColorValue;
}) {
  const track = viewport - INSET * 2;
  const overflow = content - viewport;
  if (track <= 0 || overflow <= 0) return null;
  const thumb = Math.min(track, Math.max(MIN_HEIGHT, track * viewport / content));
  return <Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
    style={[styles.thumb, { backgroundColor: color, height: thumb, transform: [{ translateY: offset.interpolate({
      inputRange: [0, overflow], outputRange: [0, track - thumb], extrapolate: 'clamp',
    }) }] }]} />;
}

const styles = StyleSheet.create({
  thumb: { position: 'absolute', top: INSET, right: INSET, width: 4, borderRadius: 2, opacity: 0.35 },
});
