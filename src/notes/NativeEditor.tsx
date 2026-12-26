import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, useWindowDimensions } from 'react-native';
import { Asset } from 'expo-asset';
import { setStringAsync } from 'expo-clipboard';
import { readAsStringAsync } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { WebView } from 'react-native-webview';
import { copyNoteCode, editorMessage, editorSettings, noteDocument } from '../../vendor/shared/notes/document';
import { currentCopy } from '../../vendor/shared/notes/model';
import type { NotesView } from '../../vendor/shared/notes/useNotes';
import { useNativeBrowser } from '../browser/context';
import { useThemeColor, useThemeMode } from '../theme/store';

export const NoteClipboard = createContext<(text: string) => Promise<unknown>>(setStringAsync);

async function loadEditor() {
  const asset = Asset.fromModule(require('../../assets/note-editor.txt'));
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('client.notes.invalid');
  const script = await readAsStringAsync(asset.localUri);
  return noteDocument({ nonce: randomUUID().replaceAll('-', ''), script });
}

export function NativeEditor({ view }: { view: NotesView }) {
  const { library, language } = view;
  const browser = useNativeBrowser();
  const writeClipboard = useContext(NoteClipboard);
  const editor = useRef<WebView>(null);
  const key = useRef(library.editorKey).current;
  const [html, setHtml] = useState('');
  const [ready, setReady] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const dark = useThemeMode() === 'dark';
  const color = useThemeColor();
  const { fontScale } = useWindowDimensions();
  const source = useMemo(() => ({ html }), [html]);

  useEffect(() => {
    if (!view.active || !dialogOpen) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      editor.current?.injectJavaScript('document.querySelector("dialog[open]")?.close();true;');
      return true;
    });
    return () => back.remove();
  }, [view.active, dialogOpen]);

  useEffect(() => {
    let stopped = false;
    void loadEditor().then(value => { if (!stopped) setHtml(value); })
      .catch(() => { if (!stopped) library.notify('invalid'); });
    return () => { stopped = true; };
  }, [library]);

  useEffect(() => {
    if (!ready || !library.selected || library.editorKey !== key) return;
    const settings = { ...editorSettings(language, dark, 16 * fontScale), mobile: true,
      mode: library.options.preferences.mode(), shortcuts: library.options.preferences.shortcuts(),
      writing: library.options.preferences.writing(),
      splitRatio: library.options.preferences.splitRatio(true),
      markdown: currentCopy(library.selected)?.markdown, palette: {
        paper: color('#fff', 'surface'), ink: color('#181818', 'ink'), muted: color('#718078', 'muted'),
        accent: color('#078762', 'accent'), line: color('#e2e8e6', 'border'),
      } };
    editor.current?.injectJavaScript('window.receiveNote(' + JSON.stringify(settings) + ');true;');
  }, [ready, library, key, language, dark, color, fontScale]);

  if (!html) return <ActivityIndicator color={color('#078762', 'accent')} />;
  return <WebView ref={editor} source={source} textZoom={100} style={{ flex: 1, backgroundColor: color('#fff', 'surface') }}
    originWhitelist={['*']} onShouldStartLoadWithRequest={request => request.url === 'about:blank'}
    allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
    sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false} setSupportMultipleWindows={false}
    javaScriptCanOpenWindowsAutomatically={false} onError={() => library.notify('invalid')}
    onMessage={event => {
      if (key !== library.editorKey) return;
      let value: unknown;
      try { value = JSON.parse(event.nativeEvent.data); } catch { return; }
      const data = editorMessage(value);
      if (data?.type === 'openLink' && view.active && !view.dialog && !dialogOpen) {
        // A link tap also focuses the editable WebView. Release it before showing the browser.
        editor.current?.injectJavaScript('document.activeElement?.blur?.(); true;');
        browser.openTab(data.url);
      }
      if (data?.type === 'ready') setReady(true);
      if (data?.type === 'failed') library.notify('invalid');
      if (data?.type === 'save') void library.refresh();
      if (data?.type === 'mode') library.options.preferences.saveMode(data.mode);
      if (data?.type === 'writing') library.options.preferences.saveWriting(data.writing);
      if (data?.type === 'split') library.options.preferences.saveSplitRatio(true, data.ratio);
      if (data?.type === 'shortcuts') library.options.preferences.saveShortcuts(data.shortcuts);
      if (data?.type === 'editorDialog') setDialogOpen(data.open);
      if (data?.type === 'copyCode' && view.active && !view.dialog && !dialogOpen) {
        void copyNoteCode(writeClipboard, data.text).then(copied => {
          if (key !== library.editorKey) return;
          editor.current?.injectJavaScript('window.noteCodeCopied?.(' + JSON.stringify(copied) + ');true;');
        });
      }
      if (data?.type === 'copyTable') void view.copyText(writeClipboard, data.markdown);
      if (data?.type === 'input') library.edit({ markdown: data.markdown });
    }} />;
}
