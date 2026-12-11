import { useEffect, useRef } from 'react';
import { PixelRatio, Platform } from 'react-native';
import { WebView } from 'react-native-webview';
import * as Files from 'expo-file-system';
import * as Picker from 'expo-document-picker';
import BlobUtil from 'react-native-blob-util';
import { toByteArray } from 'base64-js';
import { mindMapHTML } from '../../vendor/packages/mind-elixir/document.js';
import { editorLabels, fileLimit, type MapTopic } from '../../vendor/shared/mind-map/model';
import { handleEditor } from '../../vendor/shared/mind-map/bridge';
import type { MapController } from '../../vendor/shared/mind-map/controller';
import { displayText, useLanguage } from '../i18n';
import { useThemeMode } from '../theme/store';
import { nativeMapPath } from './nativeMindMap';
import { nativeMapThumbnail } from './nativeMapThumbnail';

const source = { html: mindMapHTML };
export function MindMapPage({ controller, onBack }: { controller: MapController; onBack(): void }) {
  const webview = useRef<WebView>(null), last = useRef<MapTopic | null>(null), editing = useRef(false);
  const dark = useThemeMode() === 'dark', language = useLanguage();
  function render() {
    const data = { type:'render', dark, size:14 * PixelRatio.getFontScale(), cloud:true,
      labels:editorLabels(displayText), state:controller.state,
      tree:last.current === controller.tree || editing.current ? null : controller.tree };
    last.current = controller.tree;
    webview.current?.injectJavaScript('window.renderMindMap?.(' + JSON.stringify(data) + ');true;');
  }
  useEffect(() => {
    const unsubscribe = controller.subscribe(render);
    render(); void controller.open();
    return () => { unsubscribe(); controller.close(); };
  }, [controller, dark, language]);
  return <WebView ref={webview} source={source} originWhitelist={['*']} textZoom={100}
    onShouldStartLoadWithRequest={request => request.url === 'about:blank'}
    allowFileAccess={false} allowUniversalAccessFromFileURLs={false} setSupportMultipleWindows={false}
    onMessage={event => {
      let message;
      try { message = JSON.parse(event.nativeEvent.data); } catch { return; }
      editing.current = message?.type === 'edit';
      void handleEditor(controller, message, { ready: () => { last.current = null; render(); }, back: onBack,
        thumbnail: file => nativeMapThumbnail(nativeMapPath(controller.options.scope, file.hash)),
        preview: data => webview.current?.injectJavaScript('window.renderMindMap?.(' + JSON.stringify(data) + ');true;'),
        attach: async id => {
          const result = await Picker.getDocumentAsync({ copyToCacheDirectory:true, multiple:false });
          if (result.canceled) return;
          const file = result.assets[0], info = await Files.getInfoAsync(file.uri);
          if (!info.exists || info.isDirectory) throw new Error('client.mindMap.invalid');
          if (info.size > fileLimit) throw new Error('client.mindMap.limit');
          const bytes = toByteArray(await Files.readAsStringAsync(file.uri,{ encoding:Files.EncodingType.Base64 }));
          await controller.attach(id, { name:file.name, size:info.size, mime:file.mimeType || '' }, bytes);
        }, open: async file => {
          const uri = nativeMapPath(controller.options.scope, file.hash);
          if (Platform.OS === 'ios') {
            const extension = file.name.match(/\.[a-z0-9]{1,12}$/i)?.[0] ?? '';
            const preview = Files.cacheDirectory + 'mind-map-' + file.hash + extension;
            if (!(await Files.getInfoAsync(preview)).exists) await Files.copyAsync({ from: uri, to: preview });
            BlobUtil.ios.previewDocument(decodeURI(preview.replace(/^file:\/\//, '')));
          } else {
            await BlobUtil.android.actionViewIntent(uri.replace(/^file:\/\//, ''), file.mime || 'application/octet-stream');
          }
        } });
      editing.current = false;
    }} />;
}
