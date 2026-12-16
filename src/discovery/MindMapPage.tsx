import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { BackHandler, Linking, Platform, requireNativeComponent, useWindowDimensions,
  type NativeSyntheticEvent, type ViewProps } from 'react-native';
import { WebView } from 'react-native-webview';
import * as Clipboard from 'expo-clipboard';
import * as Files from 'expo-file-system';
import * as Picker from 'expo-document-picker';
import BlobUtil from 'react-native-blob-util';
import { fromByteArray, toByteArray } from 'base64-js';
import { mindMapHTML } from '@remoteai/mind-elixir/document.js';
import type { MapController } from '../../vendor/shared/mind-map/controller';
import type { MapLibrary } from '../../vendor/shared/mind-map/library';
import { librarySession } from '../../vendor/shared/mind-map/librarySession';
import { checkMapFile, maxRmindBytes } from '../../vendor/shared/mind-map/rmind';
import { checkPickedSize, exchangeFileLimit, loadPickedFile, pickerTypes, type ExportFile,
  type PickKind } from '../../vendor/shared/mind-map/editorFiles';
import { editorSession } from '../../vendor/shared/mind-map/editorSession';
import { useMapImageViewer } from '../../vendor/shared/mind-map/useMapImageViewer';
import { previewMime } from '../../vendor/shared/mind-map/thumbnail';
import type { MapFile } from '../../vendor/shared/mind-map/model';
import { MapVoice } from '../../vendor/shared/mind-map/voice';
import { startNativeRecording } from '../chat/dictation/recording';
import { nativeDownloadTarget } from '../chat/fileDownloadTarget';
import { ImageViewer } from '../chat/ImageViewer';
import { saveImage } from '../chat/saveImage';
import { displayText, useLanguage } from '../i18n';
import { useThemeMode } from '../theme/store';
import { nativeMapPath } from './nativeMindMap';
import { mapFileDrop, type MapDrop } from './mapFileDrop';

const source = { html: mindMapHTML };
const chunkSize = 192 * 1024;
const DropArea = Platform.OS === 'android' && requireNativeComponent<ViewProps & {
  rmindLimit: number; xmindLimit: number; onMapFileDrop(event: NativeSyntheticEvent<MapDrop>): void;
}>('MapFileDrop');

async function download({ name, mime, bytes }: ExportFile) {
  const target = await nativeDownloadTarget({ id: name, name, mimeType: mime, size: bytes.length });
  try {
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      await target.write(fromByteArray(bytes.subarray(offset, offset + chunkSize)));
    }
    await target.finish();
  } finally { await target.dispose(); }
}

async function openAttachment(scope: string, file: MapFile) {
  const uri = nativeMapPath(scope, file.hash);
  if (Platform.OS === 'ios') {
    const extension = file.name.match(/\.[a-z0-9]{1,12}$/i)?.[0] ?? '';
    const preview = Files.cacheDirectory + 'mind-map-' + file.hash + extension;
    if (!(await Files.getInfoAsync(preview)).exists) await Files.copyAsync({ from: uri, to: preview });
    BlobUtil.ios.previewDocument(decodeURI(preview.replace(/^file:\/\//, '')));
  } else {
    await BlobUtil.android.actionViewIntent(uri.replace(/^file:\/\//, ''), file.mime || 'application/octet-stream');
  }
}

async function readBytes(uri: string, size: number) {
  const bytes = new Uint8Array(size);
  for (let position = 0; position < size; position += chunkSize) {
    const length = Math.min(chunkSize, size - position);
    const data = await Files.readAsStringAsync(uri, { encoding: Files.EncodingType.Base64, position, length });
    const chunk = toByteArray(data);
    if (chunk.length !== length) throw new Error('client.mindMap.fileError');
    bytes.set(chunk, position);
  }
  return bytes;
}

async function pickFile(kind: PickKind = 'file', controller?: MapController) {
  const type = pickerTypes[kind];
  const result = await Picker.getDocumentAsync({ type, copyToCacheDirectory: true, multiple: false });
  if (result.canceled) return;
  const file = result.assets[0], info = await Files.getInfoAsync(file.uri);
  if (!info.exists || info.isDirectory) throw new Error('client.mindMap.invalid');
  if (controller) checkPickedSize(kind, info.size, controller.fileLimit);
  else checkMapFile(file.name, info.size);
  const bytes = await readBytes(file.uri, info.size);
  return { name: file.name, mime: file.mimeType || '', bytes };
}

interface Props { library: MapLibrary; onBack(): void }

export function MindMapPage(props: Props) {
  const controller = useSyncExternalStore(props.library.subscribe, props.library.current);
  return <MapView key={controller?.file.id || 'library'} {...props} controller={controller} />;
}

function MapView({ controller, library, onBack }: Props & { controller?: MapController }) {
  const { current, open } = useMapImageViewer(controller);
  const webview = useRef<WebView>(null);
  const { fontScale } = useWindowDimensions();
  const dark = useThemeMode() === 'dark', language = useLanguage();
  const prefs = useRef({ dark, fontScale, onBack });
  prefs.current = { dark, fontScale, onBack };
  const { editor, drop } = useMemo(() => {
    function send(data: unknown) {
      webview.current?.injectJavaScript('window.renderMindMap?.(' + JSON.stringify(data) + ');true;');
    }
    const appearance = () => ({ dark: prefs.current.dark, size: 14 * prefs.current.fontScale, text: displayText });
    const drop = DropArea ? mapFileDrop(send, readBytes, uri => {
      void Files.deleteAsync(uri, { idempotent: true }).catch(() => {});
    }) : undefined;
    const files = { library, controller, send, text: displayText, download, pick: () => pickFile(),
      nativeDrop: !!drop, readDrop: drop?.readDrop };
    if (!controller) return { drop, editor: librarySession(library, { send, files, appearance,
      back: () => prefs.current.onBack() }) };
    const { scope } = controller.options;
    const voice = new MapVoice(controller, startNativeRecording, state => send({ type: 'audio', state }));
    const editor = editorSession(controller, {
      send, voice, download, back: cover => library.back(cover),
      link: url => Linking.openURL(url), copy: text => Clipboard.setStringAsync(text),
      thumbnail: file => controller.images.thumbnail(file), viewImage: open,
      open: file => openAttachment(scope, file),
      pick: async request => {
        const file = await pickFile(request.kind, controller);
        if (file && webview.current) await loadPickedFile(controller, request, file, send);
      },
    }, appearance, files);
    return { editor, drop };
  }, [controller, library, open]);
  useEffect(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      webview.current?.injectJavaScript('window.renderMindMap?.({type:"hardwareBack"});true;');
      return true;
    });
    return () => handler.remove();
  }, []);
  useEffect(() => editor.open(), [editor]);
  useEffect(() => drop?.close, [drop]);
  useEffect(() => editor.render(), [editor, dark, language, fontScale]);
  const view = <WebView ref={webview} source={source} originWhitelist={['*']} textZoom={100}
    onShouldStartLoadWithRequest={request => request.url === 'about:blank'}
    allowFileAccess={false} allowUniversalAccessFromFileURLs={false} setSupportMultipleWindows={false}
    onMessage={event => {
      let message: unknown;
      try { message = JSON.parse(event.nativeEvent.data); } catch { return; }
      editor.receive(message);
    }} />;
  return <>
    {DropArea && drop ? <DropArea style={{ flex: 1 }} rmindLimit={maxRmindBytes} xmindLimit={exchangeFileLimit}
      onMapFileDrop={({ nativeEvent }) => drop.receive(nativeEvent)}>{view}</DropArea> : view}
    {controller && current && <ImageViewer key={current.file.hash} {...current.props} autoLoadOriginal
      save={uri => saveImage(uri, previewMime(current.file))} load={async options => {
        await controller.images.original(current.file, options);
        return nativeMapPath(controller.options.scope, current.file.hash);
      }} />}
  </>;
}
