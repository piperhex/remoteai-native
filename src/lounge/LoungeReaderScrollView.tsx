import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, View } from 'react-native';
import { t } from '../i18n';
import { createLoungeStyles } from './theme';

const THUMB_WIDTH = 4;
const THUMB_INSET = 2;
const MIN_THUMB_HEIGHT = 36;

export function LoungeReaderScrollView({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const offset = useRef(new Animated.Value(0)).current;
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  const onScroll = useMemo(() => Animated.event([{ nativeEvent: { contentOffset: { y: offset } } }],
    { useNativeDriver: true }), [offset]);
  const track = viewport - THUMB_INSET * 2;
  const overflow = content - viewport;
  const thumb = Math.min(track, Math.max(MIN_THUMB_HEIGHT, track * viewport / (content || 1)));
  return <View style={styles.viewport} onLayout={event => setViewport(event.nativeEvent.layout.height)}>
    <Animated.ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      accessibilityLabel={t('client.lounge.groupReadersTitle')} contentContainerStyle={styles.content}
      onContentSizeChange={(_, height) => setContent(height)} onScroll={onScroll} scrollEventThrottle={16}>
      {children}
    </Animated.ScrollView>
    {overflow > 0 && track > 0 && <Animated.View pointerEvents="none" accessible={false}
      importantForAccessibility="no-hide-descendants" style={[styles.thumb, { height: thumb,
        transform: [{ translateY: offset.interpolate({
          inputRange: [0, overflow], outputRange: [0, track - thumb], extrapolate: 'clamp',
        }) }] }]} />}
  </View>;
}

const useStyles = createLoungeStyles(color => ({
  viewport: { flexShrink: 1, overflow: 'hidden', borderRadius: 10 },
  content: { paddingVertical: 4 },
  thumb: { position: 'absolute', top: THUMB_INSET, right: THUMB_INSET, width: THUMB_WIDTH,
    borderRadius: THUMB_WIDTH / 2, backgroundColor: color('#838892', 'muted'), opacity: 0.35 },
}));
