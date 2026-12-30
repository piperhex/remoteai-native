import { useEffect, useMemo, useState } from 'react';
import { DeviceEventEmitter, StyleSheet, View } from 'react-native';
import {
  MOUSE_ICON_SIZE, MOUSE_PANEL_SIZE, type DesktopViewport,
} from '../../../vendor/shared/remote-desktop/geometry';
import type { DesktopInput } from '../../../vendor/shared/remote-desktop/protocol';
import { useMousePanel } from '../../../vendor/shared/remote-desktop/useMousePanel';
import { useMouseViewport } from '../../../vendor/shared/remote-desktop/useMouseViewport';
import { t } from '../../i18n';
import { DesktopMouse } from './MousePad';
import { tabletMouseInput } from './tabletMouseInput';
import { useTrackpad } from './useTrackpad';

type Cursor = { tag: number; x: number; y: number };

export function useTabletMouse(enabled: boolean, base: DesktopViewport, tag: number | null,
  send: (events: DesktopInput[]) => void) {
  const mouse = useMemo(() => tabletMouseInput(send), [send]);
  const panel = useMousePanel(enabled);
  const size = panel.expanded ? MOUSE_PANEL_SIZE : MOUSE_ICON_SIZE;
  const viewport = useMouseViewport(mouse.pointer, base, enabled ? size : undefined);
  const [nativeCursor, setNativeCursor] = useState(false);
  useEffect(() => {
    if (tag === null) return;
    const subscription = DeviceEventEmitter.addListener('tabletDisplayCursor', (cursor: Cursor) => {
      if (cursor.tag !== tag) return;
      const visible = cursor.x >= 0 && cursor.y >= 0;
      setNativeCursor(visible);
      if (visible) mouse.follow(cursor.x, cursor.y);
    });
    return () => subscription.remove();
  }, [tag, mouse]);
  useEffect(() => {
    if (enabled) return () => { mouse.reset(); setNativeCursor(false); };
  }, [enabled, mouse]);
  return { pointer: mouse.pointer, panel, viewport, wheel: mouse.wheel, nativeCursor };
}

export function TabletMouse(props: ReturnType<typeof useTabletMouse>) {
  const stage = useTrackpad({ ...props, id: 'stage' });
  return <>
    <View style={StyleSheet.absoluteFill} {...stage.panHandlers}
      accessibilityLabel={t('client.remoteDesktop.remoteDesktopTouchpad')} />
    <DesktopMouse {...props} visible horizontal />
  </>;
}
