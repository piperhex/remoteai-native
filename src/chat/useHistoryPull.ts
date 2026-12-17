import type { GestureResponderEvent } from 'react-native';
import { useHistoryPull as usePull } from '../../vendor/shared/chat/useHistoryPull';

/** Keep top-edge pulls available without the system refresh spinner covering the conversation. */
export function useHistoryPull(atTop: () => boolean, loadOlder: () => Promise<void>,
  atBottom: () => boolean, loadNewer: () => void) {
  const top = usePull(atTop, () => { void loadOlder(); });
  const bottom = usePull(atBottom, loadNewer, 'up');
  const point = ({ nativeEvent }: GestureResponderEvent) => nativeEvent.touches.length === 1
    ? { x: nativeEvent.pageX, y: nativeEvent.pageY } : undefined;
  const clear = () => { top.clear(); bottom.clear(); };
  return {
    onTouchStart: (event: GestureResponderEvent) => { top.begin(point(event)); bottom.begin(point(event)); },
    onTouchMove: (event: GestureResponderEvent) => { top.move(point(event)); bottom.move(point(event)); },
    onTouchEnd: clear, onTouchCancel: clear,
  };
}
