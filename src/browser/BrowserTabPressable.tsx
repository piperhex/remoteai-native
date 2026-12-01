import { useMemo, type ReactNode } from 'react';
import { Platform, Pressable } from 'react-native';
import { Gesture, GestureDetector, MouseButton, PointerType } from 'react-native-gesture-handler';

export interface TabMenuPoint { x: number; y: number }

export function BrowserTabPressable({ title, selected, select, openMenu, children }: {
  title: string; selected: boolean; select: () => void; openMenu: (point: TabMenuPoint) => void; children: ReactNode;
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
  const card = <Pressable accessibilityRole="button" accessibilityLabel={title}
    accessibilityState={{ selected }} onPress={select}
    onLongPress={android ? undefined : ({ nativeEvent }) => openMenu({ x: nativeEvent.pageX, y: nativeEvent.pageY })}
    onPointerDown={({ nativeEvent }) => {
      if (!android && nativeEvent.button === 2) openMenu({ x: nativeEvent.pageX, y: nativeEvent.pageY });
    }}>{children}</Pressable>;
  return android ? <GestureDetector gesture={context}>{card}</GestureDetector> : card;
}
