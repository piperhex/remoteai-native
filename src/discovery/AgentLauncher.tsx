import { Ionicons } from '@expo/vector-icons';
import { createContext, useContext, useLayoutEffect, useMemo, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View,
  type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { launcherBounds, type Launcher } from '../../vendor/shared/chat/discovery/launcher';
import { useLauncherDrag } from '../../vendor/shared/chat/discovery/useLauncherDrag';
import type { Size } from '../../vendor/shared/chat/discovery/windowBounds';
import { palette } from '../chat/styles';
import { textMetrics } from '../theme/text';

export const LibraryFooterHeight = createContext<((height: number) => void) | undefined>(undefined);

/** Only the active library contributes a footer. Empty lists and editors have no privacy notice. */
export function useLibraryFooter(active: boolean) {
  const report = useContext(LibraryFooterHeight);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (!active || !report) return;
    report(height);
    return () => report(0);
  }, [report, height, active]);
  return (event: LayoutChangeEvent) => setHeight(event.nativeEvent.layout.height);
}

const point = ({ nativeEvent }: GestureResponderEvent) => ({ x: nativeEvent.pageX, y: nativeEvent.pageY });

interface Props { launcher: Launcher; size: Size; title: string; show(): void }

export function AgentLauncher({ launcher, size, title, show }: Props) {
  const { fontScale } = useWindowDimensions();
  const [button, setButton] = useState<Size>({ width: 0, height: 0 });
  const bounds = launcherBounds({ ...size, mobile: true, scale: fontScale }, button, launcher.editor);
  const { position, start, move, finish } = useLauncherDrag(launcher, bounds);
  const responder = useMemo(() => PanResponder.create({
    // Leave taps to Pressable, including screen reader activation. Capture only after deliberate motion.
    onStartShouldSetPanResponderCapture: event => {
      start(point(event));
      return false;
    },
    onMoveShouldSetPanResponderCapture: event => move(point(event)),
    onPanResponderMove: event => move(point(event)),
    onPanResponderRelease: event => finish(point(event)),
    onPanResponderTerminate: () => finish(),
    onPanResponderTerminationRequest: () => false,
  }), [start, move, finish]);
  return <View {...responder.panHandlers} style={[styles.position, {
    left: position.x, top: position.y, opacity: button.width && size.width ? 1 : 0,
  }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={title} style={styles.launcher}
      onLayout={event => setButton(event.nativeEvent.layout)} onPress={show}>
      <Ionicons name="sparkles-outline" size={18} color="#fff" />
      <Text style={styles.text}>{title}</Text>
    </Pressable>
  </View>;
}

const styles = StyleSheet.create({
  position: { position: 'absolute', maxWidth: '100%' },
  launcher: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 40,
    paddingHorizontal: 16, paddingVertical: 6, borderRadius: 24, elevation: 5,
    backgroundColor: palette.green, shadowColor: '#000', shadowOpacity: .14,
    shadowOffset: { width: 0, height: 3 }, shadowRadius: 6 },
  text: { ...textMetrics(14, 20), flexShrink: 1, fontWeight: '600', color: '#fff' },
});
