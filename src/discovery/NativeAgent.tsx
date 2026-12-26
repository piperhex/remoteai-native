import { Ionicons } from '@expo/vector-icons';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type ReactNode } from 'react';
import { BackHandler, Keyboard, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAgentWindow, useDocumentFrame } from '../../vendor/shared/chat/discovery/agentContext';
import { changeFrame, type Frame, type Handle, type Size }
  from '../../vendor/shared/chat/discovery/windowBounds';
import type { ChatComputer } from '../../vendor/shared/remote-chat/devices';
import { palette } from '../chat/styles';
import { t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import type { AuthSession, RemoteDevice } from '../types';
import { AgentConversation } from './AgentConversation';

interface Host { device?: RemoteDevice; phone?: ChatComputer }
const ReportHost = createContext<((host: Host) => void) | null>(null);

/** Follow the device chosen in Agent Hub without mounting a second device selector. */
export function useReportAgentHost(device?: RemoteDevice, phone?: ChatComputer) {
  const report = useContext(ReportHost);
  useLayoutEffect(() => { report?.({ device, phone }); }, [report, device, phone]);
}

export function NativeAgentProvider({ children, session }: { children: ReactNode; session: AuthSession }) {
  const [host, setHost] = useState<Host>({});
  return <ReportHost.Provider value={setHost}>
    {children}
    <WindowLayer session={session} {...host} />
  </ReportHost.Provider>;
}

function WindowLayer({ session, device, phone }: Host & { session: AuthSession }) {
  useLanguage();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { open, show, hide, visible, target, last, report } = useAgentWindow(
    JSON.stringify([device?.deviceId, phone?.deviceId]));
  const [screen, setScreen] = useState<Size>({ width: 0, height: 0 });
  const [keyboard, setKeyboard] = useState<number>();
  useEffect(() => {
    if (!open) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      Keyboard.dismiss();
      hide();
      return true;
    });
    return () => back.remove();
  }, [open, hide]);
  useEffect(() => {
    if (!open) { setKeyboard(undefined); return; }
    const update = () => setKeyboard(Keyboard.metrics()?.screenY);
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillChangeFrame' : 'keyboardDidShow',
      event => setKeyboard(event.endCoordinates.screenY));
    const close = Keyboard.addListener('keyboardDidHide', () => setKeyboard(undefined));
    update();
    return () => { close.remove(); show.remove(); };
  }, [open]);
  const size = { width: screen.width, height: Math.max(0, Math.min(screen.height,
    keyboard == null ? screen.height : keyboard - insets.top)) };
  const { frame, save } = useDocumentFrame(size, target);
  const move = useHandle('move', frame, size, save);
  const nw = useHandle('nw', frame, size, save);
  const se = useHandle('se', frame, size, save);
  if (!target && !last) return null;
  const title = t('client.discovery.assistant');
  const position = target?.id && target.module !== 'presentations' ? styles.editorLauncher : styles.listLauncher;
  return <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { top: insets.top, bottom: insets.bottom },
    !target && styles.hidden]} onLayout={event => setScreen(event.nativeEvent.layout)}>
    {target && !open && <Pressable accessibilityRole="button" accessibilityLabel={title}
      style={[styles.launcher, target.id && target.module === 'mind-map' ? styles.mapLauncher : position]}
      onPress={show}>
      <Ionicons name="sparkles-outline" size={18} color="#fff" />
      <Text style={styles.launcherText}>{title}</Text>
    </Pressable>}
    <View style={[styles.panel, frame, !open && styles.hidden]}>
      <View style={styles.header}>
        <View style={styles.handle} {...move} accessible accessibilityLabel={t('client.discovery.moveChat')}>
          <Ionicons name="sparkles-outline" size={18} color={styles.action.color} />
          <Text style={styles.title}>{title}</Text>
          <Text numberOfLines={1} style={styles.name}>{target?.name}</Text>
          <Ionicons name="reorder-two-outline" size={18} color={styles.name.color} />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('client.mindMap.close')}
          onPress={() => { Keyboard.dismiss(); hide(); }} style={styles.close}>
          <Ionicons name="close-outline" size={23} color={styles.title.color} />
        </Pressable>
      </View>
      {open && target && !target.id && <View style={styles.empty}>
        <Text style={styles.hint}>{target.select}</Text>
        <Pressable accessibilityRole="button" disabled={!target.canCreate} onPress={target.create}>
          <Text style={styles.action}>{target.createLabel}</Text>
        </Pressable>
      </View>}
      {last && report && <View style={[styles.fill, !visible && styles.hidden]} key={last.session.key}>
        {device ? <AgentConversation view={{ ...last, active: visible, report }} session={session}
          device={device} phone={phone} /> : <View style={styles.empty}>
          <Text style={styles.hint}>{t('client.discovery.selectComputer')}</Text>
        </View>}
      </View>}
      <View style={[styles.grip, styles.nw]} {...nw} accessible accessibilityLabel={t('client.discovery.resizeChat')}>
        <View style={styles.corner} />
      </View>
      <View style={[styles.grip, styles.se]} {...se} accessible accessibilityLabel={t('client.discovery.resizeChat')}>
        <View style={styles.corner} />
      </View>
    </View>
  </View>;
}

function useHandle(handle: Handle, frame: Frame, size: Size, save: (value: Frame) => void) {
  const start = useRef(frame);
  const current = useRef({ frame, size });
  current.current = { frame, size };
  return useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { start.current = current.current.frame; },
    onPanResponderMove: (_, delta) => save(changeFrame(current.current.size, start.current, handle, delta)),
    onPanResponderTerminationRequest: () => false,
  }).panHandlers, [handle, save]);
}

const useStyles = createThemedStyles(color => ({
  hidden: { display: 'none' },
  fill: { flex: 1, paddingBottom: 8, backgroundColor: color(palette.background, 'canvas') },
  // Leave the canvas tools, sheet tabs, note outline and bottom navigation available while the chat is closed.
  listLauncher: { bottom: 76 }, editorLauncher: { bottom: 116 }, mapLauncher: { top: 76 },
  launcher: { position: 'absolute', right: 16, flexDirection: 'row', alignItems: 'center',
    gap: 7, minHeight: 40, paddingHorizontal: 16, paddingVertical: 6, borderRadius: 24, elevation: 5,
    backgroundColor: palette.green, shadowColor: '#000', shadowOpacity: .14,
    shadowOffset: { width: 0, height: 3 }, shadowRadius: 6 },
  launcherText: { ...textMetrics(14, 20), fontWeight: '600', color: '#fff' },
  panel: { position: 'absolute', borderRadius: 16, overflow: 'hidden', borderWidth: 1,
    borderColor: color(palette.border, 'border'), backgroundColor: color('#fff', 'surface'), elevation: 12 },
  header: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1,
    borderColor: color(palette.border, 'border') },
  handle: { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center',
    paddingVertical: 8, paddingLeft: 18, minHeight: 46 },
  title: { ...textMetrics(14, 20), color: color(palette.ink, 'ink'), fontWeight: '600', flexShrink: 1 },
  name: { ...textMetrics(14, 20), color: color(palette.muted, 'muted'), flex: 1 },
  close: { width: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  empty: { flex: 1, gap: 12, alignItems: 'center', justifyContent: 'center', padding: 16 },
  action: { ...textMetrics(14, 20), fontWeight: '600', color: color(palette.green, 'accent') },
  hint: { ...textMetrics(14, 20), textAlign: 'center', color: color(palette.muted, 'muted') },
  grip: { position: 'absolute', height: 24, width: 24, alignItems: 'center', justifyContent: 'center' },
  nw: { left: 0, top: 0, transform: [{ rotate: '180deg' }] }, se: { right: 0, bottom: 0 },
  corner: { height: 13, width: 13, borderBottomWidth: 2, borderRightWidth: 2,
    borderBottomRightRadius: 9, opacity: .5, borderColor: color(palette.muted, 'muted') },
}));
