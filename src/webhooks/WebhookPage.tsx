import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text,
  View, useWindowDimensions } from 'react-native';
import { WebView } from 'react-native-webview';
import { Asset } from 'expo-asset';
import { setStringAsync } from 'expo-clipboard';
import { readAsStringAsync } from 'expo-file-system';
import { createWebhookBridge, parseMessage } from '../../vendor/shared/webhooks/native/bridge';
import type { OpenInboxThread } from '../../vendor/shared/webhooks/reference';
import { useWebhookComposer } from '../../vendor/shared/webhooks/useWebhookDraft';
import type { HostMessage, Settings } from '../../vendor/shared/webhooks/native/protocol';
import { useNativeBrowser } from '../browser/context';
import { DiscoveryBackButton } from '../discovery/DiscoveryPage';
import { t, useLanguage } from '../i18n';
import { useThemeColor, useThemeMode } from '../theme/store';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { useWebviewSource } from '../theme/useWebviewSource';
import type { WebhookSession } from './session';

interface Props {
  inbox: WebhookSession;
  active: boolean;
  onBack: () => void;
  onOpenThread: OpenInboxThread;
}

const READY_TIMEOUT = 30_000;

async function loadDocument() {
  const asset = Asset.fromModule(require('../../assets/webhooks.html'));
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('client.webhooks.failed');
  return readAsStringAsync(asset.localUri);
}

async function copy(value: string) {
  if (!await setStringAsync(value)) throw new Error('client.webhooks.copyFailed');
}

function useDocument({ inbox, active, onBack, onOpenThread }: Props) {
  const webview = useRef<WebView>(null);
  const browser = useNativeBrowser();
  const [generation, setGeneration] = useState(0);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [html, setHtml] = useState('');
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const compose = useWebhookComposer(inbox.client, onOpenThread, active && foreground);
  const bridge = useMemo(() => createWebhookBridge(inbox.client, copy, compose), [inbox, generation, compose]);
  const live = useRef(bridge);
  live.current = bridge;
  const mode = useThemeMode();
  const language = useLanguage();
  const { fontScale } = useWindowDimensions();
  const color = useThemeColor();
  const source = useWebviewSource(html, { mode, background: color('#fff', 'surface'),
    foreground: color('#181818', 'ink') }, generation);
  const settings = useMemo<Settings>(() => ({ type: 'settings', language, mode, fontScale,
    active: active && foreground }), [active, foreground, language, mode, fontScale]);
  const emit = useCallback((message: HostMessage) => {
    if (live.current !== bridge) return;
    webview.current?.injectJavaScript('window.nativeWebhookMessage?.(' + JSON.stringify(message) + '); true;');
  }, [bridge]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    let current = true;
    void loadDocument().then(value => { if (current) setHtml(value); })
      .catch(() => { if (current) setPhase('error'); });
    return () => { current = false; };
  }, [generation]);
  useEffect(() => {
    if (phase !== 'loading' || !settings.active) return;
    const timeout = setTimeout(() => setPhase('error'), READY_TIMEOUT);
    return () => clearTimeout(timeout);
  }, [phase, settings.active, generation]);
  useEffect(() => {
    if (phase === 'ready') emit(settings);
  }, [emit, phase, settings]);
  useEffect(() => {
    if (phase !== 'ready' || !settings.active) return;
    return inbox.subscribe(() => emit({ type: 'changed' }));
  }, [emit, phase, settings.active, inbox]);
  useEffect(() => {
    if (!active) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (phase === 'ready') emit({ type: 'back' });
      else onBack();
      return true;
    });
    return () => subscription.remove();
  }, [active, emit, onBack, phase]);

  const receive = (raw: string) => {
    if (live.current !== bridge) return;
    const message = parseMessage(raw);
    if (!message) return;
    if (message.type === 'ready') emit(settings);
    if (message.type === 'mounted') setPhase('ready');
    if (message.type === 'request') {
      const progress = () => emit({ type: 'progress', id: message.id });
      void bridge(message, settings.active, progress).then(emit);
    }
    if (!settings.active) return;
    if (message.type === 'close') onBack();
    if (message.type === 'visit') browser.openTab(message.url);
    if (message.type === 'thread') onOpenThread(message.deviceId, message.threadId);
  };
  const fail = () => { if (live.current === bridge) setPhase('error'); };
  const retry = () => { setPhase('loading'); setHtml(''); setGeneration(value => value + 1); };
  return { source, generation, phase, webview, receive, fail, retry, loaded: !!html };
}

export function WebhookPage(props: Props) {
  const { source, generation, phase, webview, receive, fail, retry, loaded } = useDocument(props);
  const styles = useStyles();
  const color = useThemeColor();
  return <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    {loaded && phase !== 'error' && <WebView key={generation} ref={webview} source={source}
      style={styles.fill} containerStyle={styles.fill} javaScriptEnabled textZoom={100}
      scrollEnabled={false} bounces={false} originWhitelist={['*']}
      allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
      sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false} setSupportMultipleWindows={false}
      javaScriptCanOpenWindowsAutomatically={false} keyboardDisplayRequiresUserAction
      onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
      onContentProcessDidTerminate={fail} onRenderProcessGone={fail} onError={fail}
      onMessage={({ nativeEvent }) => receive(nativeEvent.data)} />}
    {phase !== 'ready' && <View style={styles.mask}>
      <DiscoveryBackButton onBack={props.onBack} />
      <View style={styles.status}>
        {phase === 'loading' ? <ActivityIndicator color={color('#138475', 'accent')} /> : <>
          <Text accessibilityRole="alert" style={styles.issue}>{t('client.webhooks.failed')}</Text>
          <Pressable accessibilityRole="button" onPress={retry} style={styles.action}>
            <Text style={styles.label}>{t('client.webhooks.refresh')}</Text>
          </Pressable>
        </>}
      </View>
    </View>}
  </KeyboardAvoidingView>;
}

const useStyles = createThemedStyles(color => ({
  fill: { flex: 1, backgroundColor: color('#fff', 'surface') },
  mask: { ...StyleSheet.absoluteFillObject, backgroundColor: color('#fff', 'surface') },
  status: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20 },
  issue: { ...textMetrics(14, 22), maxWidth: 400, color: color('#c44545', 'danger') },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  label: { ...textMetrics(14, 22), color: color('#138475', 'accent'), flexShrink: 1 },
}));
