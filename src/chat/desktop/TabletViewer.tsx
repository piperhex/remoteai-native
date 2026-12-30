import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, DeviceEventEmitter, findNodeHandle, KeyboardAvoidingView, NativeModules, Platform,
  Pressable, requireNativeComponent, StyleSheet, Text, View, type ViewProps,
} from 'react-native';
import { TabletTools } from './TabletTools';
import { TabletMouse, useTabletMouse } from './TabletMouse';
import { StatusBar } from 'expo-status-bar';
import type { DesktopInput } from '../../../vendor/shared/remote-desktop/protocol';
import { desktopViewport } from '../../../vendor/shared/remote-desktop/geometry';
import {
  orientTablet, tabletErrorKey, type TabletMode, type TabletStream, type TabletStatus,
} from '../../../vendor/shared/remote-desktop/tablet';
import { Modal } from '../../components/Modal';
import { t, useLanguage } from '../../i18n';
import { textMetrics } from '../../theme/text';
import { useTerminalOrientation } from '../terminal/useTerminalOrientation';
import { DesktopKeyboard } from './DesktopKeyboard';
import { useDesktopWindow } from './useDesktopWindow';

type Update = Partial<TabletStatus> & { tag: number; hz: number; rendered?: number; mbps?: number };
type Props = {
  toolsVisible?: boolean;
  stream: TabletStream; mode: TabletMode; close: () => void; fail: (reason: ReturnType<typeof tabletErrorKey>) => void;
};
const Surface = Platform.OS === 'android'
  ? requireNativeComponent<ViewProps & { direct: boolean }>('RemoteTabletSurface') : null;
const bridge = NativeModules.DesktopWindow as {
  tabletAttach(tag: number, offer: string, width: number, height: number, fps: number): Promise<void>;
  tabletInput(tag: number, events: string): void;
};

function useSurface({ stream, fail }: Props, mode: TabletMode) {
  const [tag, setTag] = useState<number | null>(null);
  const [status, update] = useState<Update>();
  const surface = useCallback((node: View | null) => { if (node) setTag(findNodeHandle(node)); }, []);
  const send = useCallback((events: DesktopInput[]) => {
    if (tag !== null) bridge.tabletInput(tag, JSON.stringify(events));
  }, [tag]);
  const input = useCallback((event: DesktopInput) => send([event]), [send]);
  const { width, height, fps } = mode;
  useEffect(() => {
    if (tag === null) return;
    let active = true;
    const subscription = DeviceEventEmitter.addListener('tabletDisplayUpdate', (message: Update) => {
      if (message.tag !== tag || !active) return;
      if (message.state === 'ended') return fail(tabletErrorKey(message.error || 'ended'));
      update(old => message.state && message.state !== 'connected' ? message : { ...old, ...message });
    });
    void bridge.tabletAttach(tag, JSON.stringify(stream.offer), width, height, fps)
      .catch(() => { if (active) fail(tabletErrorKey('modeError')); });
    return () => { active = false; subscription.remove(); };
  }, [tag, stream, fail, width, height, fps]);
  return { surface, tag, send, input, status };
}

export function TabletViewer(props: Props) {
  useLanguage();
  const { close, toolsVisible = true } = props;
  const [size, resize] = useState({ width: 0, height: 0 });
  const [direct, setDirect] = useState(true);
  const [keyboard, setKeyboard] = useState(false);
  const [expanded, expand] = useState(false);
  const [stats, showStats] = useState(false);
  const window = useDesktopWindow(true);
  const orientation = useTerminalOrientation(true, { initialLandscape: true });
  const landscape = useRef(true);
  if (!orientation.rotating && !keyboard && size.width && size.height) landscape.current = size.width >= size.height;
  const mode = orientTablet(props.mode, landscape.current);
  const { surface, tag, send, status, input } = useSurface(props, mode);
  const connected = status?.state === 'connected';
  const mouseEnabled = connected && !direct && !keyboard;
  const mouse = useTabletMouse(mouseEnabled, desktopViewport(size, mode), tag, send);
  const { content } = mouse.viewport;
  const menu = (open: boolean) => { expand(open); showStats(false); };
  const toggleKeyboard = () => { menu(false); setKeyboard(!keyboard); };
  useEffect(() => {
    if (!toolsVisible) { expand(false); showStats(false); setKeyboard(false); }
  }, [toolsVisible]);
  const back = () => {
    if (keyboard) setKeyboard(false);
    else if (expanded) menu(false);
    else if (!direct) setDirect(true);
    else close();
  };
  return <Modal visible statusBarStyle="light" onRequestClose={back} onShow={orientation.onShow}
    hardwareAccelerated statusBarTranslucent navigationBarTranslucent presentationStyle="fullScreen"
    supportedOrientations={['portrait', 'landscape-left', 'landscape-right']}>
    <StatusBar style="light" hidden />
    <KeyboardAvoidingView style={s.root} behavior="padding" enabled={keyboard}>
      <View ref={window.stage} style={s.root} collapsable={false} onLayout={({ nativeEvent }) => {
        // The IME can briefly collapse the stage when switching keyboard tabs. Unmounting
        // the surface here would discard the authenticated receiver and its client ID.
        const { width, height } = nativeEvent.layout;
        if (width > 0 && height > 0) resize({ width, height });
        window.update();
      }}>
        {Surface && content.width > 0 && <Surface ref={surface} direct={!mouseEnabled}
          importantForAccessibility={mouseEnabled ? 'no' : 'auto'}
          accessibilityLabel={t('client.remoteDesktop.remoteDesktopTouchpad')}
          style={{ position: 'absolute', left: content.x, top: content.y, width: content.width, height: content.height }} />}
        {mouseEnabled && <TabletMouse {...mouse} />}
        {(!connected || orientation.error) && <View style={s.waiting} pointerEvents="box-none">
          {!connected && <ActivityIndicator color="#fff" />}
          <Text style={s.text} accessibilityRole="alert">{orientation.error || t(status?.state === 'paused'
            ? 'client.tabletDisplay.paused' : status?.state === 'reconnecting'
              ? 'client.tabletDisplay.reconnecting' : 'client.tabletDisplay.connecting')}</Text>
          <Pressable accessibilityRole="button" onPress={close} style={s.stop}>
            <Text style={s.text}>{t('client.tabletDisplay.stop')}</Text>
          </Pressable>
        </View>}
        <TabletTools visible={toolsVisible} expanded={expanded} expand={menu}
          direct={direct} toggleDirect={() => { menu(false); setKeyboard(false); setDirect(!direct); }}
          keyboard={keyboard} toggleKeyboard={toggleKeyboard}
          rotate={() => { menu(false); setKeyboard(false); orientation.rotate(); }} stats={stats}
          toggleStats={() => { setKeyboard(false); showStats(!stats); }} close={close}>
          {connected && stats && <Stats mode={mode} status={status} />}
        </TabletTools>
      </View>
      {keyboard && <DesktopKeyboard input={input} close={() => setKeyboard(false)}
        supported platform={props.stream.offer.platform ?? 'windows'} compact={landscape.current} />}
    </KeyboardAvoidingView>
  </Modal>;
}

function Stats({ mode, status }: { mode: TabletMode; status: Update }) {
  const lines = [
    [status.route === 'usb' ? 'USB' : t('client.tabletDisplay.lan'),
      status.codec === 'h265' ? 'H.265' : status.codec === 'h264' ? 'H.264' : ''].filter(Boolean).join(' · '),
    t('client.tabletDisplay.mode', { ...mode }),
    t('client.tabletDisplay.actual', { hz: status.hz.toFixed(1) }),
    t('client.tabletDisplay.received', { fps: status.received?.toFixed(1) ?? '–' }),
    t('client.tabletDisplay.decoded', { fps: status.decoded?.toFixed(1) ?? '–' }),
    t('client.tabletDisplay.bitrate', { mbps: status.mbps?.toFixed(1) ?? '–' }),
    t('client.tabletDisplay.latency', { ms: status.decodeMs?.toFixed(1) ?? '–' }),
    t('client.tabletDisplay.pending', { count: status.pending ?? 0 }),
  ];
  return <View style={s.stats} pointerEvents="none">
    {lines.map((line, index) => <Text key={index} style={s.sample}>{line}</Text>)}
  </View>;
}


const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  waiting: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center',
    gap: 12, backgroundColor: '#080b12ee', padding: 16 },
  text: { ...textMetrics(15, 22), color: '#fff', maxWidth: 400, textAlign: 'center' },
  stop: { backgroundColor: '#333d50', borderRadius: 10, paddingHorizontal: 18, paddingVertical: 10 },
  stats: { borderRadius: 12, backgroundColor: '#171c28ee', paddingVertical: 10, paddingHorizontal: 16 },
  sample: { ...textMetrics(13, 19), color: '#e7edf8', fontVariant: ['tabular-nums'] },
});
