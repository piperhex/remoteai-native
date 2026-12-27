import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Platform, Pressable,
  Text, useWindowDimensions, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { Asset } from 'expo-asset';
import { readAsStringAsync } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { useViewActive } from '../../vendor/shared/RetainedView';
import type { PresentationHostMessage } from '../../vendor/shared/presentation/nativeProtocol';
import { t, useLanguage } from '../i18n';
import { useThemeColor, useThemeMode } from '../theme/store';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import { useWebviewSource } from '../theme/useWebviewSource';
import { PresentationTransfer, type InitialPresentation, type SavePresentation } from './presentationTransfer';

interface Props {
  active?: boolean;
  initial: InitialPresentation;
  onSave?: SavePresentation;
  assistant?: { open: boolean; toggle(): void };
  reload?(): Promise<InitialPresentation | undefined>;
  closeRef?: Ref<() => void>;
  flushRef?: Ref<() => Promise<boolean>>;
  onBack(): void;
  onEditingChange?(editing: boolean): void;
  onDirtyChange?(dirty: boolean, name?: string): void;
}

async function loadPage() {
  const asset = Asset.fromModule(require('../../assets/presentation.html'));
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('client.filePreview.unavailable');
  return readAsStringAsync(asset.localUri);
}

function usePage(active: boolean) {
  const [html, setHtml] = useState('');
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let current = true;
    void loadPage().then(page => { if (current) setHtml(page); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, []);
  useEffect(() => {
    if (!active || failed || ready) return;
    const startup = setTimeout(() => setFailed(true), 30_000);
    return () => clearTimeout(startup);
  }, [active, failed, ready]);
  return { html, failed, ready, setReady, fail: () => setFailed(true) };
}

function useTransfer(initial: InitialPresentation, save?: SavePresentation) {
  const transfer = useRef<PresentationTransfer | undefined>(undefined);
  useEffect(() => {
    const service = new PresentationTransfer(initial, save);
    transfer.current = service;
    return () => {
      transfer.current = undefined;
      void service.dispose().catch(() => console.warn('Could not clean up presentation transfer.'));
    };
  }, [initial, save]);
  return transfer;
}

const flushTimeout = 60_000;

function useEditorFlush(ref: Props['flushRef'], active: boolean, send: (message: PresentationHostMessage) => void) {
  const sequence = useRef(0);
  const pending = useRef<{ id: number; finish(saved: boolean): void } | undefined>(undefined);
  useEffect(() => () => pending.current?.finish(false), [active]);
  useImperativeHandle(ref, () => () => {
    if (!active || pending.current) return Promise.resolve(false);
    return new Promise<boolean>(resolve => {
      const id = ++sequence.current;
      const finish = (saved: boolean) => {
        clearTimeout(timer);
        pending.current = undefined;
        resolve(saved);
      };
      const timer = setTimeout(() => finish(false), flushTimeout);
      pending.current = { id, finish };
      send({ type: 'flush', id });
    });
  }, [active, send]);
  return (message: Record<string, unknown>) => {
    const request = pending.current;
    if (request && request.id === message.id) request.finish(message.saved === true);
  };
}

export function PresentationPage(props: Props) {
  const { initial, onEditingChange, reload } = props;
  const [session, setSession] = useState({ initial, attempt: 0 });
  useLayoutEffect(() => {
    onEditingChange?.(true);
    return () => onEditingChange?.(false);
  }, [onEditingChange]);
  async function retry() {
    const file = reload ? await reload() : initial;
    if (file) setSession(({ attempt }) => ({ initial: file, attempt: attempt + 1 }));
  }
  // Each renderer needs a new token and separate transfer state so an old reply cannot reach it.
  return <PageSession key={session.attempt} {...props} initial={session.initial} retry={retry} />;
}

function PageSession({ active: visible, initial, onBack, onSave, assistant, onDirtyChange, closeRef, flushRef, retry }:
  Props & { retry(): void }) {
  const retained = useViewActive();
  const active = retained && visible !== false;
  const language = useLanguage();
  const { fontScale } = useWindowDimensions();
  const mode = useThemeMode();
  const color = useThemeColor();
  const styles = useStyles();
  const { html, failed, ready, setReady, fail } = usePage(active);
  const source = useWebviewSource(html, {
    mode, background: color('#fff', 'surface'), foreground: color('#17251f', 'ink'),
  });
  const frame = useRef<WebView>(null);
  const [token] = useState(() => randomUUID());
  const transfer = useTransfer(initial, onSave);
  const emit = useCallback((message: PresentationHostMessage) => {
    frame.current?.injectJavaScript('window.presentationMessage?.(' + JSON.stringify(message) + '); true;');
  }, []);
  const flushed = useEditorFlush(flushRef, active && ready && !failed && !!onSave, emit);
  const assistantOpen = onSave && assistant?.open;

  useEffect(() => {
    if (!ready || failed) return;
    emit({ type: 'settings', token, mode, language, fontScale, active, library: !!onSave, assistantOpen,
      theme: { '--ink': color('#17251f', 'ink'), '--panel': color('#fff', 'surface'),
        '--muted': color('#718079', 'muted'), '--line': color('#dfe8e3', 'border'),
        '--app-accent': color('#0b9b7c', 'accent'), '--danger': color('#c44545', 'danger') } });
  }, [ready, failed, token, mode, language, fontScale, active, onSave, assistantOpen, emit, color]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  const back = useCallback(() => {
    if (ready && !failed) emit({ type: 'back' });
    else onBack();
  }, [ready, failed, emit, onBack]);
  useImperativeHandle(closeRef, () => back, [back]);
  useEffect(() => {
    // LibraryPage routes hardware back through closeRef, including after resuming a retained view.
    if (!active || onSave) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => listener.remove();
  }, [active, back, onSave]);

  function receive(raw: string) {
    let message: Record<string, unknown>;
    try { message = JSON.parse(raw); } catch { return; }
    if (!message || typeof message !== 'object') return;
    if (message.type === 'ready') return setReady(true);
    // Only the trusted outer page receives the session token, never the document iframe.
    if (message.token !== token) return;
    if (message.type === 'flushed') return flushed(message);
    if (message.type === 'close') { if (active) onBack(); return; }
    if (message.type === 'assistant') { if (active && onSave && ready && !failed) assistant?.toggle(); return; }
    if (message.type === 'dirty' && typeof message.dirty === 'boolean') {
      return onDirtyChange?.(message.dirty, typeof message.name === 'string' ? message.name.slice(0, 255) : undefined);
    }
    const id = message.id;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || !transfer.current) return;
    if (!active && (message.type === 'write' || message.type === 'store') && message.offset === 0) {
      return emit({ type: 'reply', id, error: 'client.filePreview.unavailable' });
    }
    void transfer.current.run(message).then(data => emit({ type: 'reply', id, data })).catch(error =>
      emit({ type: 'reply', id, error: error instanceof Error && error.message === 'client.presentations.tooLarge'
        ? error.message : 'client.presentations.invalid' }));
  }

  return <KeyboardAvoidingView style={[styles.page, !active && styles.hidden]}
    behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    {failed ? <View style={styles.fallback}>
      <Text accessibilityRole="alert" style={styles.notice}>{t('client.filePreview.unavailable')}</Text>
      <Pressable accessibilityRole="button" onPress={retry} style={styles.action}>
        <Text style={styles.link}>{t('client.mobile.retryPreview')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onBack} style={styles.action}>
        <Text style={styles.link}>{t('client.mobile.back')}</Text>
      </Pressable>
    </View> : <>
      {!!html && <WebView ref={frame} style={styles.page} source={source} textZoom={100}
        onMessage={event => receive(event.nativeEvent.data)}
        onError={fail} onContentProcessDidTerminate={fail} onRenderProcessGone={fail}
        originWhitelist={['about:blank', 'about:srcdoc']} scrollEnabled={false} bounces={false}
        allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
        sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false} setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false} keyboardDisplayRequiresUserAction
        onShouldStartLoadWithRequest={({ url, isTopFrame }) =>
          url === 'about:blank' || (!isTopFrame && url === 'about:srcdoc')} />}
      {!ready && <ActivityIndicator style={styles.fallback} color={color('#0b9b7c', 'accent')} />}
    </>}
  </KeyboardAvoidingView>;
}

const useStyles = createThemedStyles(color => ({
  page: { flex: 1, backgroundColor: color('#fff', 'surface') },
  hidden: { display: 'none' },
  fallback: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center',
    justifyContent: 'center', backgroundColor: color('#fff', 'surface') },
  notice: { ...textMetrics(14, 22), color: color('#c44545', 'danger'), paddingHorizontal: 16, maxWidth: 400 },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  link: { ...textMetrics(16, 24), color: color('#0b9b7c', 'accent') },
}));
