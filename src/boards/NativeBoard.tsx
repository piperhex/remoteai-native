import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { Asset } from 'expo-asset';
import { readAsStringAsync } from 'expo-file-system';
import { WebView } from 'react-native-webview';
import { boardDocument, boardMessage, boardSettings } from '../../vendor/shared/boards/document';
import { useBoardLoading, type BoardsView } from '../../vendor/shared/boards/useBoards';
import { currentCopy } from '../../vendor/shared/replicas/model';
import { useThemeColor, useThemeMode } from '../theme/store';

async function loadEditor() {
  const asset = Asset.fromModule(require('../../vendor/packages/excalidraw/editor.txt'));
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('client.boards.invalid');
  return (await readAsStringAsync(asset.localUri)) + '\ntrue;';
}

export function NativeBoard({ view }: { view: BoardsView }) {
  const { library, language } = view;
  const editor = useRef<WebView>(null);
  const key = useRef(library.editorKey).current;
  const [script, setScript] = useState('');
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useBoardLoading(library);
  const dark = useThemeMode() === 'dark';
  const color = useThemeColor();
  // Large HTML strings can become empty documents in Android loadDataWithBaseURL.
  // Keep the document small and load the trusted offline bundle as a WebView user script.
  const source = useMemo(() => ({ html: boardDocument() }), []);

  useEffect(() => {
    let stopped = false;
    void loadEditor().then(value => { if (!stopped) setScript(value); })
      .catch(() => { if (!stopped) library.notify('invalid'); });
    return () => { stopped = true; };
  }, [library]);

  useEffect(() => {
    if (!ready || !library.selected || library.editorKey !== key) return;
    const settings = boardSettings(language, dark, color('#078762', 'accent'), color('#718078', 'muted'));
    const scene = loaded ? undefined : currentCopy(library.selected)?.scene;
    editor.current?.injectJavaScript('window.receiveBoard(' + JSON.stringify({ ...settings, scene }) + ');true;');
  }, [ready, library, key, loaded, language, dark, color]);

  const backgroundColor = color('#fff', 'surface');
  // Android's injectedJavaScript wraps the whole editor in a second Java string, exhausting
  // smaller heaps before a newly created board can return to the list. Send the bundle once.
  const android = Platform.OS === 'android';
  return <View style={{ flex: 1, backgroundColor }}>
    {!!script && <WebView ref={editor} source={source} injectedJavaScript={android ? undefined : script}
      onLoad={android ? () => editor.current?.injectJavaScript(script) : undefined}
      style={{ flex: 1, backgroundColor }}
      originWhitelist={['*']} onShouldStartLoadWithRequest={request => request.url === 'about:blank'}
      allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
      sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false} setSupportMultipleWindows={false}
      javaScriptCanOpenWindowsAutomatically={false} onError={() => library.notify('invalid')}
      onRenderProcessGone={() => library.notify('invalid')} onContentProcessDidTerminate={() => library.notify('invalid')}
      onMessage={event => {
        if (key !== library.editorKey) return;
        let data: unknown;
        try { data = JSON.parse(event.nativeEvent.data); } catch { return; }
        const message = boardMessage(data);
        if (message?.type === 'ready') setReady(true);
        if (message?.type === 'failed') library.notify('invalid');
        if (message?.type === 'loaded') setLoaded(true);
        if (message?.type === 'save') void library.refresh();
        if (message?.type === 'input') library.changeScene(message.scene);
      }} />}
    {!loaded && library.notice !== 'invalid' && <ActivityIndicator color={color('#078762', 'accent')}
      style={[StyleSheet.absoluteFill, { backgroundColor }]} />}
  </View>;
}
