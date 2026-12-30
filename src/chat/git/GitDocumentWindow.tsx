import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View,
  useWindowDimensions } from 'react-native';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Asset } from 'expo-asset';
import { readAsStringAsync } from 'expo-file-system';
import Storage from 'expo-sqlite/kv-store';
import { LOG_OPTIONS_KEY, logOptions } from '../../../vendor/shared/git/timeline/logOptions';
import { createGitBridge } from '../../../vendor/shared/git/native/bridge';
import {
  parseDocumentMessage, type GitHostMessage, type GitSettings,
} from '../../../vendor/shared/git/native/protocol';
import type { GitClient } from '../../../vendor/shared/remote-chat/gitTypes';
import type { DownloadClient } from '../../../vendor/shared/remote-chat/downloads';
import { t, useLanguage } from '../../i18n';
import { createThemedStyles } from '../../theme/styles';
import { textMetrics } from '../../theme/text';
import { useThemeColor, useThemeMode } from '../../theme/store';
import { useWebviewSource } from '../../theme/useWebviewSource';
import { ProjectBrowserWindow } from '../ProjectBrowserWindow';
import { gitDeviceActions } from './deviceActions';

interface Props {
  client: GitClient; cwd: string; active: boolean; connected: boolean;
  foreground?: boolean; downloads?: DownloadClient; onClose: () => void; onHide?: () => void;
}

const READY_TIMEOUT = 30_000;

async function loadLogOptions() {
  try { return logOptions(JSON.parse(await Storage.getItem(LOG_OPTIONS_KEY) ?? '{}')); }
  catch { return logOptions(); }
}

/** The retained host keeps commit drafts and open reviews alive until an explicit close. */
export function GitDocumentWindow(props: Props) {
  const { client, cwd, active, connected, downloads, onClose, onHide } = props;
  const mode = useThemeMode();
  const language = useLanguage();
  const styles = useStyles();
  const color = useThemeColor();
  const { fontScale } = useWindowDimensions();
  const safeArea = useSafeAreaInsets();
  const [html, setHtml] = useState('');
  const [preferences, setPreferences] = useState(() => logOptions());
  const saving = useRef(Promise.resolve());
  const [generation, setGeneration] = useState(0);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const webview = useRef<WebView>(null);
  const bridge = useMemo(() => createGitBridge(client, cwd, gitDeviceActions(downloads)),
    [client, cwd, downloads, generation]);
  const current = useRef(bridge);
  current.current = bridge;
  const source = useWebviewSource(html, { mode, background: 'transparent', foreground: color('#202c29', 'ink') },
    generation);
  const settings: GitSettings = { type: 'settings', mode, language, fontScale, safeArea, cwd, connected,
    logOptions: preferences,
    active: active && props.foreground !== false, checks: !!client.checks, downloads: !!downloads };
  const previous = useRef('');
  const emit = useCallback((message: GitHostMessage) => {
    if (current.current !== bridge) return;
    webview.current?.injectJavaScript('window.nativeGitMessage?.(' + JSON.stringify(message) + '); true;');
  }, [bridge]);
  const update = (force: boolean) => {
    const key = JSON.stringify(settings);
    if (force || key !== previous.current) {
      previous.current = key;
      emit(settings);
    }
  };
  useEffect(() => {
    let closed = false;
    const load = async () => {
      const asset = Asset.fromModule(require('../../../assets/git.html'));
      await asset.downloadAsync();
      if (!asset.localUri) throw new Error('client.git.unableToLoadGitPleaseTryAgain');
      const [text, options] = await Promise.all([readAsStringAsync(asset.localUri), loadLogOptions()]);
      if (!closed) { setPreferences(options); setHtml(text); }
    };
    void load().catch(() => { if (!closed) setPhase('error'); });
    return () => { closed = true; };
  }, [generation]);
  useEffect(() => {
    if (phase !== 'loading' || !active) return;
    const timer = setTimeout(() => setPhase('error'), READY_TIMEOUT);
    return () => clearTimeout(timer);
  }, [active, generation, phase]);
  useEffect(() => { if (phase === 'ready') update(false); });
  useEffect(() => {
    if (!settings.active || !connected || phase === 'error') bridge.close();
    return () => bridge.close();
  }, [bridge, settings.active, connected, phase === 'error']);
  useEffect(() => () => { if (current.current === bridge) previous.current = ''; }, [bridge]);

  const back = () => {
    if (phase === 'ready') emit({ type: 'back' });
    else (onHide ?? onClose)();
  };
  const receive = (raw: string) => {
    if (current.current !== bridge) return;
    const message = parseDocumentMessage(raw);
    if (!message) return;
    if (message.type === 'ready') { update(true); return; }
    if (message.type === 'mounted') { setPhase('ready'); return; }
    if (message.type === 'closed') { onClose(); return; }
    if (message.type === 'hidden') { (onHide ?? onClose)(); return; }
    if (message.type === 'logOptions' && settings.active) {
      setPreferences(message.options);
      saving.current = saving.current.then(() => Storage.setItem(LOG_OPTIONS_KEY, JSON.stringify(message.options)))
        .catch(() => { /* The active document still retains its preferences if storage is unavailable. */ });
    }
    if (message.type === 'request') void bridge(message, settings).then(emit);
    if (message.type === 'watch' || message.type === 'unwatch') bridge.observe(message, settings, emit);
  };
  const retry = () => { setHtml(''); setPhase('loading'); setGeneration(value => value + 1); };
  const fail = () => { if (current.current === bridge) setPhase('error'); };
  return <ProjectBrowserWindow active={active} preparing={false} onHide={onHide ? back : undefined} onClose={back}>
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {!!html && phase !== 'error' && <WebView key={generation} ref={webview} source={source}
        style={styles.browser} containerStyle={styles.browser} javaScriptEnabled textZoom={100}
        scrollEnabled={false} bounces={false} originWhitelist={['about:blank']}
        allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
        sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false} setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false} keyboardDisplayRequiresUserAction
        onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
        onContentProcessDidTerminate={fail} onRenderProcessGone={fail} onError={fail}
        onMessage={({ nativeEvent }) => receive(nativeEvent.data)} />}
      {phase !== 'ready' && <View style={styles.loading}>
        {phase === 'loading' ? <ActivityIndicator color={color('#138475', 'accent')} /> : <>
          <Text accessibilityRole="alert" style={styles.error}>{t('client.git.unableToLoadGitPleaseTryAgain')}</Text>
          <Pressable accessibilityRole="button" onPress={retry} style={styles.action}>
            <Text style={styles.label}>{t('client.terminal.retry')}</Text>
          </Pressable>
        </>}
        <Pressable accessibilityRole="button" onPress={onClose} style={styles.action}>
          <Text style={styles.label}>{t('client.git.closeGit')}</Text>
        </Pressable>
      </View>}
    </KeyboardAvoidingView>
  </ProjectBrowserWindow>;
}

const useStyles = createThemedStyles(color => ({
  fill: { flex: 1 },
  browser: { flex: 1, backgroundColor: 'transparent' },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center',
    padding: 24, gap: 10, backgroundColor: color('#fff', 'surface') },
  error: { ...textMetrics(14, 22), color: color('#c44545', 'danger'), maxWidth: 400 },
  label: { ...textMetrics(14, 22), color: color('#138475', 'accent'), flexShrink: 1 },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, maxWidth: 400 },
}));
