import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, useWindowDimensions } from 'react-native';
import { Asset } from 'expo-asset';
import { setStringAsync } from 'expo-clipboard';
import { readAsStringAsync } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { WebView } from 'react-native-webview';
import { copyNoteCode, editorMessage, editorSettings, noteDocument } from '../../vendor/shared/notes/document';
import { currentCopy } from '../../vendor/shared/notes/model';
import { useEditorReload } from '../../vendor/shared/notes/useEditorReload';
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
  const request = useCallback((id: number) => {
    editor.current?.injectJavaScript('window.requestNoteBookmark?.(' + id + ');true;');
  }, []);
  const { frame, receive: bookmark, ready, markReady } = useEditorReload(language, view.active, request);
  const [dialog, setDialog] = useState<typeof frame>();
  const dialogOpen = dialog === frame;
  const active = useRef(frame);
  active.current = frame;
  const resume = useRef(false);
  resume.current = view.active && !view.dialog;
  const dark = useThemeMode() === 'dark';
  const color = useThemeColor();
  const { fontScale } = useWindowDimensions();
  const source = useMemo(() => ({ html }), [html]);

  useLayoutEffect(() => {
    // Android can return hardware keyboard focus to the title when the old WebView is removed.
    // Reclaim it on mount only, so a subsequent tap on the title wins while the document loads.
    if (frame.position?.selection && resume.current) editor.current?.requestFocus();
  }, [frame]);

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
    if (!ready || !library.selected || library.editorKey !== key || language !== frame.layout) return;
    const settings = { ...editorSettings(language, dark, 16 * fontScale), mobile: true,
      position: frame.position, resume: resume.current,
      mode: library.options.preferences.mode(), shortcuts: library.options.preferences.shortcuts(),
      writing: library.options.preferences.writing(),
      splitRatio: library.options.preferences.splitRatio(true),
      markdown: currentCopy(library.selected)?.markdown, palette: {
        paper: color('#fff', 'surface'), ink: color('#181818', 'ink'), muted: color('#718078', 'muted'),
        accent: color('#078762', 'accent'), line: color('#e2e8e6', 'border'),
      } };
    editor.current?.injectJavaScript('window.receiveNote(' + JSON.stringify(settings) + ');true;');
  }, [frame, ready, library, key, language, dark, color, fontScale]);

  if (!html) return <ActivityIndicator color={color('#078762', 'accent')} />;
  return <WebView key={frame.layout} ref={editor} source={source} textZoom={100}
    style={{ flex: 1, backgroundColor: color('#fff', 'surface') }}
    originWhitelist={['*']} onShouldStartLoadWithRequest={request => request.url === 'about:blank'}
    allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
    sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false} setSupportMultipleWindows={false}
    javaScriptCanOpenWindowsAutomatically={false} onError={() => library.notify('invalid')}
    onMessage={event => {
      if (key !== library.editorKey || active.current !== frame) return;
      let value: unknown;
      try { value = JSON.parse(event.nativeEvent.data); } catch { return; }
      const data = editorMessage(value);
      if (data?.type === 'openLink' && view.active && !view.dialog && !dialogOpen) {
        // A link tap also focuses the editable WebView. Release it before showing the browser.
        editor.current?.injectJavaScript('document.activeElement?.blur?.(); true;');
        browser.openTab(data.url);
      }
      if (data?.type === 'bookmark') bookmark(data);
      if (data?.type === 'ready') markReady();
      if (data?.type === 'failed') library.notify('invalid');
      if (data?.type === 'save') void library.refresh();
      if (data?.type === 'mode') library.options.preferences.saveMode(data.mode);
      if (data?.type === 'writing') library.options.preferences.saveWriting(data.writing);
      if (data?.type === 'split') library.options.preferences.saveSplitRatio(true, data.ratio);
      if (data?.type === 'shortcuts') library.options.preferences.saveShortcuts(data.shortcuts);
      if (data?.type === 'editorDialog') setDialog(data.open ? frame : undefined);
      if (data?.type === 'copyCode' && view.active && !view.dialog && !dialogOpen) {
        void copyNoteCode(writeClipboard, data.text).then(copied => {
          if (key !== library.editorKey || active.current !== frame) return;
          editor.current?.injectJavaScript('window.noteCodeCopied?.(' + JSON.stringify(copied) + ');true;');
        });
      }
      if (data?.type === 'copyTable') void view.copyText(writeClipboard, data.markdown);
      if (data?.type === 'input') library.edit({ markdown: data.markdown });
    }} />;
}
