import { messageKeys } from '../../vendor/shared/project-browser/messageKeys';
import { displayText, displayError } from '../i18n/index';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, useWindowDimensions,
  View } from 'react-native';
import { ProjectBrowserWindow } from './ProjectBrowserWindow';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import { Asset } from 'expo-asset';
import { readAsStringAsync } from 'expo-file-system';
import type { ProjectBrowserClient } from '../../vendor/shared/project-browser/protocol';
import { handleBrowserRequest, type BrowserHostMessage,
  type BrowserSettings } from '../../vendor/shared/project-browser/nativeBridge';
import type { BrowserHost } from '../../vendor/shared/project-browser/entryActions';
import { isNativeSshBrowserAction,
  type NativeSshBrowserAction } from '../../vendor/shared/terminal/nativeSshBrowserAction';

import { t, useLanguage } from '../i18n';
import { useThemeColor, useThemeMode } from '../theme/store';
import { useWebviewSource } from '../theme/useWebviewSource';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { useFilePreferences, setFileAutoSave } from '../settings/filePreferences';
import { readBrowserSession, saveBrowserSession } from './projectBrowserSessions';
import type { DocumentsSnapshot } from '../../vendor/shared/project-browser/documents';
import { projectBrowserHost } from './projectBrowserHost';
import { readOfficeScript } from './officeScript';
import { savePresentationCopy } from '../discovery/presentationFiles';
import { readWorkbookScript } from '../workbooks/editorScript';
import type { ScriptPanel } from '../../vendor/shared/terminal/TerminalWorkspaceProvider';
import { handleNativeScriptAction, nativeScriptState } from '../../vendor/shared/project-browser/nativeScripts';
import { useChatFileReference, useChatFileSelection } from '../../vendor/shared/chat/ChatFileReferences';
import { usePresentationRequest } from '../../vendor/shared/chat/projectPresentation';
import { getChatPolicy, isDirectChat, subscribeChatPolicy } from '../../vendor/shared/remote-chat/policy';

// The initial checkpoint can arrive before the WebView has painted its first frame.
const notifyAfterPaint = `requestAnimationFrame(() => requestAnimationFrame(() =>
  window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'painted' })))); true;`;

export function ProjectBrowser({ client, cwd, connected, active, onClose, onHide, onPrepared, title, subtitle,
  host: suppliedHost, ssh, children, scripts, initialPresentation }: {
  client: ProjectBrowserClient; cwd: string; connected: boolean; active: boolean; onClose: () => void;
  title?: string; subtitle?: string; host?: BrowserHost; children?: ReactNode;
  onHide?: () => void;
  onPrepared?: () => void;
  initialPresentation?: string;
  scripts?: ScriptPanel;
  ssh?: { settings: NonNullable<BrowserSettings['ssh']>; onAction: (action: NativeSshBrowserAction) => void;
    initialView?: ReactNode };
}) {
  const language = useLanguage();
  const { fontScale } = useWindowDimensions();
  const color = useThemeColor();
  const styles = useStyles();
  const preferences = useFilePreferences();
  const browserConnected = connected && (active || !!onHide);
  const policy = useSyncExternalStore(subscribeChatPolicy, () => getChatPolicy('relay'));
  const previewMode = useSyncExternalStore(subscribeChatPolicy,
    () => client.previewMode ?? (isDirectChat() ? 'direct' : 'relay'));
  const webview = useRef<WebView>(null);
  const reference = useChatFileReference();
  const quoteSelection = useChatFileSelection();
  const focusAfterClose = useRef<(() => void) | null>(null);
  const transfer = useMemo(() => new AbortController(), [client, cwd]);
  const host = useMemo(() => suppliedHost ?? ({ ...projectBrowserHost(client, transfer.signal),
    reference: async (entry: Parameters<typeof reference>[0]) => { focusAfterClose.current = reference(entry); },
    quoteSelection: async (selection: Parameters<typeof quoteSelection>[0]) => {
      focusAfterClose.current = quoteSelection(selection);
    },
  }), [client, transfer, reference, quoteSelection, suppliedHost]);
  useEffect(() => () => transfer.abort(), [transfer]);
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [renderState, setRenderState] = useState<'loading' | 'mounted' | 'painted'>('loading');
  const ready = renderState !== 'loading';
  const [fullscreen, setFullscreen] = useState(false);
  const [generation, setGeneration] = useState(0);
  const currentGeneration = useRef(generation);
  const previousSettings = useRef('');
  const recover = () => { setRenderState('loading'); setFullscreen(false); setGeneration(++currentGeneration.current); };
  const mode = useThemeMode();
  const source = useWebviewSource(html, { mode, background: color('#fff', 'surface'),
    foreground: color('#202c29', 'ink'), variables: { '--panel': color('#fff', 'surface') } });
  const emit = (message: BrowserHostMessage) => {
    // Request IDs restart with the renderer; a late reply must not resolve a new request with the same ID.
    if (generation !== currentGeneration.current) return;
    webview.current?.injectJavaScript(`window.projectBrowserMessage?.(${JSON.stringify(message)}); true;`);
  };
  const close = () => { if (ready) emit({ type: 'close' }); else onClose(); };
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const asset = Asset.fromModule(require('../../assets/project-browser.html'));
      await asset.downloadAsync();
      if (!asset.localUri) throw new Error('Missing browser asset');
      const content = await readAsStringAsync(asset.localUri);
      if (!cancelled) setHtml(content);
    };
    void load().catch(() => {
      if (!cancelled) setError('client.projectBrowser.theFileBrowserCouldNotLoadPleaseReopenIt');
    });
    return () => { cancelled = true; };
  }, []);
  const update = (restore = false) => {
    const settings: BrowserSettings = {
      type: 'settings', language, cwd, themeMode: mode, fontScale, initialPresentation,
      pdfPreview: { policy, mode: previewMode },
      connected: browserConnected && preferences.ready,
      autoSaveDelay: active ? preferences.delay : 0,
      scripts: scripts && !ssh ? nativeScriptState(scripts) : undefined,
      ssh: ssh?.settings, capabilities: { entryActions: host.entryActions, downloadDirectory: host.downloadDirectory,
        canDownload: !!host.download, reference: !!host.reference,
        quoteSelection: !!host.quoteSelection, blame: !!client.blame },
      labels: Object.fromEntries(messageKeys.map(text => [text, displayText(text)])),
      theme: { '--ink': color('#202c29', 'ink'), '--muted': color('#718078', 'muted'),
        '--panel': color('#fff', 'surface'), '--bg': color('#f5f8f6', 'canvas'),
        '--line': color('#dfe5e1', 'border'), '--green': color('#138475', 'accent'),
        '--green-soft': color('#e6f8f1', 'accentSoft'), '--green-dark': color('#106a5c', 'accent'),
        '--browser-on-accent': color('#fff', 'canvas') } };
    // Parent chat renders recreate callbacks and script panels even when their bridge data is unchanged.
    const serialized = JSON.stringify(settings);
    if (!restore && serialized === previousSettings.current) return;
    previousSettings.current = serialized;
    emit(restore ? { ...settings, snapshot: readBrowserSession(client, cwd) } : settings);
  };
  useEffect(() => { if (ready) update(); },
    [ready, active, browserConnected, cwd, language, fontScale, color, mode, preferences, host, ssh, scripts, policy,
      previewMode, initialPresentation]);
  const preparing = !!onPrepared;
  usePresentationRequest(cwd, active && ready && preferences.ready && browserConnected && !ssh,
    path => emit({ type: 'openPresentation', path }));
  useEffect(() => {
    if (preparing && renderState === 'mounted' && preferences.ready) webview.current?.injectJavaScript(notifyAfterPaint);
  }, [preparing, renderState, preferences.ready, generation]);
  useEffect(() => { if (renderState === 'painted' || error) onPrepared?.(); }, [renderState, error, onPrepared]);
  const receive = (raw: string) => {
    if (generation !== currentGeneration.current) return;
    let message: unknown;
    try { message = JSON.parse(raw); } catch { return; }
    if (!message || typeof message !== 'object' || !('type' in message)) return;
    try {
      if (handleNativeScriptAction(message, { panel: ssh ? undefined : scripts, cwd,
        connected: connected && active })) { setError(''); return; }
    } catch (error) { setError(displayError(error)); return; }
    if (isNativeSshBrowserAction(message)) { ssh?.onAction(message); return; }
    if (message.type === 'ready') { update(true); return; }
    if (message.type === 'painted') { setRenderState('painted'); return; }
    if (message.type === 'fullscreen' && 'active' in message && typeof message.active === 'boolean') {
      setFullscreen(message.active); return;
    }
    if (message.type === 'snapshot' || message.type === 'closed') {
      if (message.type === 'snapshot' && (!('cwd' in message) || message.cwd !== cwd)) return;
      if ('snapshot' in message && message.snapshot && typeof message.snapshot === 'object'
        && 'tabs' in message.snapshot && Array.isArray(message.snapshot.tabs)) {
        saveBrowserSession(client, cwd, message.snapshot as DocumentsSnapshot);
      }
      // The first checkpoint is posted after the file browser has mounted with its initial settings.
      if (message.type === 'snapshot') {
        setRenderState(state => state === 'loading' ? 'mounted' : state);
        if ('id' in message && typeof message.id === 'number' && Number.isSafeInteger(message.id)) {
          emit({ type: 'snapshotAck', id: message.id });
        }
        return;
      }
      const focus = focusAfterClose.current;
      focusAfterClose.current = null;
      if (focus && onHide) {
        // A completed reference closes the renderer's bridge. Restore its checkpoint for the next visit.
        onHide(); recover();
      } else onClose();
      if (focus) requestAnimationFrame(focus);
      return;
    }
    if (message.type === 'preferences' && 'delay' in message && typeof message.delay === 'number') {
      void setFileAutoSave(message.delay).then(saved => {
        if (!saved) setError('未能保存设置，请重试。');
      });
      return;
    }
    void handleBrowserRequest(raw, { client, cwd, host, connected: browserConnected, officeScript: readOfficeScript,
      workbookScript: readWorkbookScript, savePresentationCopy, signal: transfer.signal })
      .then(reply => { if (reply) emit(reply); });
  };
  return <ProjectBrowserWindow active={active} preparing={preparing} onHide={onHide} onClose={close}>
    <SafeAreaProvider><SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.header, fullscreen && styles.hidden]}>
          <Ionicons name="folder-open-outline" size={21} color={color('#202c29', 'ink')} />
          <View style={styles.heading}>
            <Text style={styles.title}>{title ?? t("client.projectBrowser.browseFiles")}</Text>
            <Text style={styles.subtitle}>{subtitle ?? cwd.split(/[\\/]/).filter(Boolean).at(-1)}</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel={t("client.projectBrowser.closeFileBrowser")}
            style={styles.close} onPress={close}><Ionicons name="close" size={24} color={color('#202c29', 'ink')} /></Pressable>
        </View>
        {ssh?.initialView ?? <View style={styles.fill}>
          {!!html && <WebView key={generation} ref={webview} source={source} style={styles.screen} javaScriptEnabled
            containerStyle={styles.screen} onLoadStart={() => setRenderState('loading')}
            onContentProcessDidTerminate={recover} onRenderProcessGone={recover}
            scrollEnabled={false} bounces={false} originWhitelist={['about:blank', 'about:srcdoc']}
            allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
            sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false} setSupportMultipleWindows={false}
            javaScriptCanOpenWindowsAutomatically={false} keyboardDisplayRequiresUserAction
            onShouldStartLoadWithRequest={({ url, isTopFrame }) => url === 'about:blank' || (!isTopFrame && url === 'about:srcdoc')}
            onMessage={({ nativeEvent }) => receive(nativeEvent.data)}
            onError={() => {
              setRenderState('loading'); setFullscreen(false);
              setError('client.projectBrowser.theFileBrowserCouldNotLoadPleaseReopenIt');
            }} />}
          {!ready && !error && <View style={styles.loading}>
            <ActivityIndicator color={color('#138475', 'accent')} />
          </View>}
        </View>}
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{displayError(error)}</Text>}
        {children}
      </KeyboardAvoidingView>
    </SafeAreaView></SafeAreaProvider>
  </ProjectBrowserWindow>;
}

const useStyles = createThemedStyles(color => ({
  screen: { flex: 1, backgroundColor: color('#fff', 'surface') },
  fill: { flex: 1 },
  loading: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', backgroundColor: color('#fff', 'surface') },
  hidden: { display: 'none' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, minHeight: 60,
    borderBottomWidth: 1, borderBottomColor: color('#dfe5e1', 'border') },
  heading: { flex: 1, minWidth: 0 },
  title: { ...textMetrics(16, 24), fontWeight: '600', color: color('#202c29', 'ink') },
  subtitle: { ...textMetrics(12, 18), color: color('#718078', 'muted') },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  error: { ...textMetrics(14, 22), color: color('#c44545', 'danger'), padding: 16, maxWidth: 400 },
}));
