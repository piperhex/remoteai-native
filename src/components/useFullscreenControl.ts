import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { floatingControls, FULLSCREEN_CONTROL_SIZE, type Point } from './floatingControls';

export { FULLSCREEN_CONTROL_SIZE } from './floatingControls';
const DRAG_THRESHOLD = 6;

export function useFullscreenControl(dismiss: () => void, layout: 'menu' | 'tools' = 'menu') {
  const insets = useSafeAreaInsets();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [saved, setSaved] = useState<Point>();
  const [menuHeight, setMenuHeight] = useState(layout === 'tools' ? FULLSCREEN_CONTROL_SIZE : 0);
  const { position, save, menuStyle, detailStyle } = floatingControls(size, insets, { layout, saved, menuHeight });
  const latest = useRef({ position, save, dismiss });
  latest.current = { position, save, dismiss };
  const grab = useRef({ x: 0, y: 0 });
  const dragging = useRef(false);
  useEffect(() => {
    if (layout === 'menu' && size.width) setSaved(latest.current.position);
  }, [size.width, size.height, insets, layout]);
  const responder = useMemo(() => {
    // PanResponder resets dx/dy when it takes over from Pressable. Retain the original grab point,
    // including the motion before takeover and the last sample when a quick swipe ends.
    const move = ({ nativeEvent }: GestureResponderEvent) => setSaved(latest.current.save({
      x: nativeEvent.pageX - grab.current.x, y: nativeEvent.pageY - grab.current.y,
    }));
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: ({ nativeEvent }) => {
        dragging.current = false;
        const start = latest.current.position;
        grab.current = { x: nativeEvent.pageX - start.x, y: nativeEvent.pageY - start.y };
        return false;
      },
      onMoveShouldSetPanResponderCapture: (_event, gesture) => Math.hypot(gesture.dx, gesture.dy) > DRAG_THRESHOLD,
      onPanResponderGrant: event => { dragging.current = true; latest.current.dismiss(); move(event); },
      onPanResponderMove: move,
      onPanResponderRelease: move,
      onPanResponderTerminationRequest: () => false,
    });
  }, []);
  return {
    ready: size.width > 0 && size.height > 0,
    position: { left: position.x, top: position.y },
    handlers: responder.panHandlers,
    canPress: () => !dragging.current,
    onLayout: (event: LayoutChangeEvent) => setSize(event.nativeEvent.layout),
    onMenuLayout: (event: LayoutChangeEvent) => setMenuHeight(event.nativeEvent.layout.height),
    menuStyle, detailStyle,
  };
}
