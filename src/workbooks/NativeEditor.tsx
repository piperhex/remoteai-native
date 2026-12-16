import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, useWindowDimensions } from 'react-native';
import { Asset } from 'expo-asset';
import { randomUUID } from 'expo-crypto';
import { readAsStringAsync } from 'expo-file-system';
import { fromByteArray, toByteArray } from 'base64-js';
import { WebView } from 'react-native-webview';
import { workbookDocument } from '../../vendor/shared/workbooks/document';
import { preferences, editorEvent } from '../../vendor/shared/workbooks/editorMessages';
import type { EditorCommand } from '../../vendor/shared/workbooks/protocol';
import type { WorkbookView } from '../../vendor/shared/workbooks/useWorkbooks';
import { useThemeColor, useThemeMode } from '../theme/store';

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

export function NativeEditor({ view }: { view: WorkbookView }) {
  const { library, language } = view;
  const editor = useRef<WebView>(null);
  const [html, setHtml] = useState('');
  const [ready, setReady] = useState(0);
  const dark = useThemeMode() === 'dark';
  const color = useThemeColor();
  const { fontScale } = useWindowDimensions();
  const source = useMemo(() => ({ html }), [html]);
  const failed = () => library.editorFailed();

  useEffect(() => {
    let active = true;
    void loadDocument().then(value => { if (active) setHtml(value); })
      .catch(() => { if (active) library.editorFailed(); });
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

  if (!html) return <ActivityIndicator color={color('#078762', 'accent')} />;
  return <WebView ref={editor} source={source} textZoom={100}
    style={{ flex: 1, backgroundColor: color('#fff', 'surface') }}
    originWhitelist={['*']} onShouldStartLoadWithRequest={request => request.url === 'about:blank'}
    allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
    sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false} setSupportMultipleWindows={false}
    javaScriptCanOpenWindowsAutomatically={false} onError={failed}
    onMessage={event => {
      let value: unknown;
      try { value = JSON.parse(event.nativeEvent.data); } catch { return; }
      const message = editorEvent(value, toByteArray);
      if (message?.type === 'ready') setReady(count => count + 1);
      else if (message) view.receive(message);
    }} />;
}
