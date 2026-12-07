import { useCallback, useEffect, useRef } from 'react';
import { BackHandler, Keyboard, NativeEventEmitter, NativeModules, Platform, useWindowDimensions } from 'react-native';
import { useHorizontalSwipe } from '../navigation/useHorizontalSwipe';

interface BrowserGestureBridge {
  setCloseShortcutEnabled?: (enabled: boolean) => void;
  setEnabled: (enabled: boolean) => void;
  hideKeyboard?: () => void;
  addListener: (event: string) => void;
  removeListeners: (count: number) => void;
}
const bridge = NativeModules.BrowserGestures as BrowserGestureBridge | undefined;
const EDGE_WIDTH = 28;

export function useBrowserCloseShortcut(visible: boolean, close: () => void) {
  const current = useRef(close); current.current = close;
  useEffect(() => {
    const shortcuts = Platform.OS === 'ios' ? NativeModules.BrowserCloseShortcut : bridge;
    if (!visible || !shortcuts?.setCloseShortcutEnabled) return;
    const listener = new NativeEventEmitter(shortcuts).addListener('browserCloseTab', () => current.current());
    shortcuts.setCloseShortcutEnabled(true);
    return () => { shortcuts.setCloseShortcutEnabled(false); listener.remove(); };
  }, [visible]);
}

/** Both system Back edges follow the same browser history and overlay dismissal rules. */
export function useBrowserBack(enabled: boolean, back: () => void, onDismissKeyboard?: () => void) {
  const action = useRef(back); action.current = back;
  const dismiss = useRef(onDismissKeyboard); dismiss.current = onDismissKeyboard;
  const navigate = useCallback(() => {
    if (Platform.OS === 'android' && Keyboard.isVisible()) {
      if (bridge?.hideKeyboard) bridge.hideKeyboard();
      else Keyboard.dismiss();
      dismiss.current?.();
      return;
    }
    action.current();
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const hardware = BackHandler.addEventListener('hardwareBackPress', () => { navigate(); return true; });
    const events = bridge && Platform.OS === 'android' ? new NativeEventEmitter(bridge) : undefined;
    const edge = events?.addListener('browserEdgeNavigation', navigate);
    bridge?.setEnabled(true);
    return () => { hardware.remove(); edge?.remove(); bridge?.setEnabled(false); };
  }, [enabled, navigate]);
  return navigate;
}

export function useBrowserNavigationGestures(enabled: boolean, back: () => void, onDismissKeyboard?: () => void) {
  const navigate = useBrowserBack(enabled, back, onDismissKeyboard);
  const { width } = useWindowDimensions();
  const edge = useRef<'left' | 'right'>('left');
  const onLeft = useCallback(() => { if (edge.current === 'right') navigate(); }, [navigate]);
  const onRight = useCallback(() => { if (edge.current === 'left') navigate(); }, [navigate]);
  const shouldStart = useCallback((event: { nativeEvent: { pageX: number } }) => {
    const x = event.nativeEvent.pageX;
    edge.current = x < width / 2 ? 'left' : 'right';
    return x <= EDGE_WIDTH || x >= width - EDGE_WIDTH;
  }, [width]);
  return useHorizontalSwipe({ enabled, onLeft, onRight, shouldStart }).panHandlers;
}
