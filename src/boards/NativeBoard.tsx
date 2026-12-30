import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView, type WebViewProps } from 'react-native-webview';
import { boardMessage, boardSettings } from '../../vendor/shared/boards/document';
import { useBoardLoading, type BoardsView } from '../../vendor/shared/boards/useBoards';
import { currentCopy } from '../../vendor/shared/replicas/model';
import { useThemeColor, useThemeMode } from '../theme/store';
import { loadBoardEditor } from './editorSource';

export function NativeBoard({ view }: { view: BoardsView }) {
  const { library, language } = view;
  const editor = useRef<WebView>(null);
  const key = useRef(library.editorKey).current;
  const [editorProps, setEditorProps] = useState<Pick<WebViewProps, 'source' | 'injectedJavaScript'>>();
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useBoardLoading(library);
  const dark = useThemeMode() === 'dark';
  const color = useThemeColor();

  useEffect(() => {
    let stopped = false;
    void loadBoardEditor().then(value => { if (!stopped) setEditorProps(value); })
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
  return <View style={{ flex: 1, backgroundColor }}>
    {editorProps && <WebView ref={editor} {...editorProps}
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
