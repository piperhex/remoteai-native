import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Asset } from 'expo-asset';
import { randomUUID } from 'expo-crypto';
import { readAsStringAsync } from 'expo-file-system';
import { fromByteArray, toByteArray } from 'base64-js';
import { WebView } from 'react-native-webview';
import { workbookDocument } from '../../vendor/shared/workbooks/document';
import { preferences, editorEvent } from '../../vendor/shared/workbooks/editorMessages';
import type { EditorCommand } from '../../vendor/shared/workbooks/protocol';
import { useEditorStartup } from '../../vendor/shared/workbooks/useEditorStartup';
import type { WorkbookEditorView } from '../../vendor/shared/workbooks/useWorkbookPreview';
import { useLibraryStyles } from '../discovery/libraryStyles';
import { t } from '../i18n';
import { useThemeMode } from '../theme/store';

async function loadDocument() {
  const asset = Asset.fromModule(require('../../vendor/packages/xlsx-viewer/editor.txt'));
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('missing');
  const source = await readAsStringAsync(asset.localUri);
  return workbookDocument(randomUUID().replaceAll('-', ''), { source });
}

function script(message: EditorCommand) {
  const body = message.type === 'open' && message.bytes
    ? { ...message, bytes: fromByteArray(message.bytes) } : message;
  return 'window.receiveWorkbook?.(' + JSON.stringify(body) + ');true;';
}

export function NativeEditor({ view }: { view: WorkbookEditorView }) {
  const { library, language } = view;
  const editor = useRef<WebView>(null);
  const [html, setHtml] = useState('');
  const [ready, setReady] = useState(0);
  const startup = useEditorStartup(library);
  const dark = useThemeMode() === 'dark';
  const styles = useLibraryStyles();
  const { fontScale } = useWindowDimensions();
  const source = useMemo(() => ({ html }), [html]);
  const failed = () => ready ? library.editorFailed() : library.editorUnavailable();

  useEffect(() => {
    let active = true;
    void loadDocument().then(value => { if (active) setHtml(value); })
      .catch(() => { if (active) library.editorUnavailable(); });
    return () => { active = false; };
  }, [library]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') void library.flush();
    });
    return () => subscription.remove();
  }, [library]);

  useEffect(() => {
    if (!ready) return;
    const settings = preferences(language, true, dark, fontScale);
    editor.current?.injectJavaScript(script({ type: 'settings', settings }));
  }, [language, dark, fontScale, ready]);

  useEffect(() => {
    if (ready) return library.attach(message => editor.current?.injectJavaScript(script(message)));
  }, [library, ready]);

  const webView = html && <WebView ref={editor} source={source} textZoom={100} style={styles.page}
    originWhitelist={['*']} onShouldStartLoadWithRequest={request => request.url === 'about:blank'}
    allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
    sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false} setSupportMultipleWindows={false}
    javaScriptCanOpenWindowsAutomatically={false} onError={failed} onLoad={startup.waitForReply}
    onMessage={event => {
      let value: unknown;
      try { value = JSON.parse(event.nativeEvent.data); } catch { return; }
      const message = editorEvent(value, toByteArray);
      if (message?.type === 'ready') {
        startup.ready();
        setReady(count => count + 1);
      } else if (message) view.receive(message);
    }} />;
  return <View style={styles.page}>
    {webView || null}
    {!ready && <View style={[styles.page, StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      <Text accessibilityLiveRegion="polite" style={styles.caption}>{t('client.workbooks.opening')}</Text>
    </View>}
  </View>;
}
