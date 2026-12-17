import { useMemo, type ReactNode } from 'react';
import { Platform, Pressable, type PressableProps } from 'react-native';
import { Gesture, GestureDetector, MouseButton, PointerType } from 'react-native-gesture-handler';

export interface MenuPoint { x: number; y: number }

export function ContextPressable({ title, selected, expanded, select, openMenu, children, style }: {
  title: string; selected?: boolean; select: () => void; openMenu: (point: MenuPoint) => void;
  children: ReactNode; style?: PressableProps['style']; expanded?: boolean;
}) {
  const android = Platform.OS === 'android';
  // Android also delivers secondary mouse clicks to Pressable as ordinary taps.
  // Recognize the mouse button natively before the release can select the tab.
  const context = useMemo(() => Gesture.LongPress().mouseButton(MouseButton.RIGHT).runOnJS(true)
    .onBegin(event => {
      if (event.pointerType === PointerType.MOUSE) openMenu({ x: event.absoluteX, y: event.absoluteY });
    }).onStart(event => {
      if (event.pointerType !== PointerType.MOUSE) openMenu({ x: event.absoluteX, y: event.absoluteY });
    }), [openMenu]);
  const card = <Pressable accessibilityRole="button" accessibilityLabel={title} style={style}
    accessibilityState={{ selected, expanded }} onPress={select}
    onLongPress={android ? undefined : ({ nativeEvent }) => openMenu({ x: nativeEvent.pageX, y: nativeEvent.pageY })}
    onPointerDown={({ nativeEvent }) => {
      if (!android && nativeEvent.button === 2) openMenu({ x: nativeEvent.pageX, y: nativeEvent.pageY });
    }}>{children}</Pressable>;
  return android ? <GestureDetector gesture={context}>{card}</GestureDetector> : card;
}
