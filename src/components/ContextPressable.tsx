import { useMemo, useRef, type ReactNode } from 'react';
import { Platform, Pressable, type PressableProps } from 'react-native';
import { Gesture, GestureDetector, MouseButton, PointerType } from 'react-native-gesture-handler';

export interface MenuPoint { x: number; y: number }

export function ContextPressable({ title, selected, expanded, select, openMenu, children, style, disabled }: {
  title: string; selected?: boolean; select: () => void; openMenu?: (point: MenuPoint) => void;
  children: ReactNode; style?: PressableProps['style']; expanded?: boolean; disabled?: boolean;
}) {
  const android = Platform.OS === 'android';
  const secondary = useRef(false);
  // Android also delivers secondary mouse clicks to Pressable as ordinary taps.
  // Consume that release even when this row has no actions to display.
  const context = useMemo(() => Gesture.LongPress().enabled(!disabled).mouseButton(MouseButton.RIGHT).runOnJS(true)
    .onBegin(event => {
      secondary.current = event.pointerType === PointerType.MOUSE;
      if (secondary.current) openMenu?.({ x: event.absoluteX, y: event.absoluteY });
    }).onStart(event => {
      if (event.pointerType !== PointerType.MOUSE) openMenu?.({ x: event.absoluteX, y: event.absoluteY });
    }), [openMenu, disabled]);
  const card = <Pressable accessibilityRole="button" accessibilityLabel={title} style={style} disabled={disabled}
    accessibilityState={{ selected, expanded }}
    onPress={() => {
      if (secondary.current) { secondary.current = false; return; }
      select();
    }}
    onLongPress={android ? undefined : ({ nativeEvent }) => openMenu?.({ x: nativeEvent.pageX, y: nativeEvent.pageY })}
    onPointerDown={({ nativeEvent }) => {
      if (android || disabled) return;
      secondary.current = nativeEvent.button === 2;
      if (secondary.current) openMenu?.({ x: nativeEvent.pageX, y: nativeEvent.pageY });
    }}>{children}</Pressable>;
  return android ? <GestureDetector gesture={context}>{card}</GestureDetector> : card;
}
