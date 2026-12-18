import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Image, Linking, Platform, requireNativeComponent, Text, useWindowDimensions, View,
  type NativeSyntheticEvent, type ViewProps } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import * as Clipboard from 'expo-clipboard';
import * as Files from 'expo-file-system';
import * as Picker from 'expo-document-picker';
import BlobUtil from 'react-native-blob-util';
import { mindMapHTML } from '@remoteai/mind-elixir/document.js';
import type { MapController } from '../../vendor/shared/mind-map/controller';
import type { MapLibrary } from '../../vendor/shared/mind-map/library';
import { useMapList } from '../../vendor/shared/mind-map/useMapList';
import { useMapCover } from '../../vendor/shared/mind-map/useMapCover';
import type { MapSidebarHost } from '../../vendor/shared/mind-map/fileSession';
import { librarySession } from '../../vendor/shared/mind-map/librarySession';
import { checkMapFile, maxRmindBytes } from '../../vendor/shared/mind-map/rmind';
import { mapExportSource } from '../../vendor/shared/mind-map/exportDownloads';
import { checkPickedSize, exchangeFileLimit, loadPickedFile, pickerTypes, type ExportFile,
  type PickKind } from '../../vendor/shared/mind-map/editorFiles';
import { editorSession } from '../../vendor/shared/mind-map/editorSession';
import { useMapImageViewer } from '../../vendor/shared/mind-map/useMapImageViewer';
import { previewMime } from '../../vendor/shared/mind-map/thumbnail';
import type { MapFile } from '../../vendor/shared/mind-map/model';
import { MapVoice } from '../../vendor/shared/mind-map/voice';
import { startNativeRecording } from '../chat/dictation/recording';
import { saveExport } from '../downloads/saveExport';
import { readBytes } from './readMapFile';
import { ImageViewer } from '../chat/ImageViewer';
import { saveImage } from '../chat/saveImage';
import { displayText, useLanguage } from '../i18n';
import { useThemeMode } from '../theme/store';
import { nativeMapPath } from './nativeMindMap';
import { mapFileDrop, type MapDrop } from './mapFileDrop';
import { LibraryPage } from './LibraryPage';
import { LibraryAction } from './LibraryControls';
import { useTreeStyles } from './treeStyles';
import { useMapSession } from './useMapSession';

const source = { html: mindMapHTML };
const DropArea = Platform.OS === 'android' && requireNativeComponent<ViewProps & {
  rmindLimit: number; xmindLimit: number; onMapFileDrop(event: NativeSyntheticEvent<MapDrop>): void;
}>('MapFileDrop');

function exportMap(owner: string, { name, mime, bytes }: ExportFile) {
  return saveExport(mapExportSource(owner, name, displayText), bytes, mime);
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

interface Props { library: MapLibrary; downloadOwner: string; active: boolean; onBack(): void }

function Cover({ library, file, visible }: { library: MapLibrary; file: MapController; visible: boolean }) {
  const url = useMapCover(library, file, visible);
  const styles = useTreeStyles();
  return <View style={styles.thumbnail}>
    {url ? <Image style={styles.thumbnail} resizeMode="contain" source={{ uri: url }} />
      : <Ionicons name={file.file.stored ? 'git-network-outline' : 'download-outline'}
        size={19} color={styles.link.color} />}
  </View>;
}

export function MindMapPage(props: Props) {
  const view = useMapList(props.library, props.active, props.onBack);
  const styles = useTreeStyles();
  const { current, list, sidebar } = view;
  const notice = view.notice ? <View style={styles.banner}>
    <Text accessibilityLiveRegion="polite" style={styles.message}>{view.notice}</Text>
    <LibraryAction icon="close" label={displayText('client.notes.dismiss')} onPress={view.dismiss} />
  </View> : undefined;
  return <MapView key={current?.file.id || 'library'} {...props} controller={current} sidebar={sidebar}>
    {!current && <LibraryPage view={list} notice={notice} thumbnail={(id, visible) =>
      <Cover library={view.library} file={view.records.get(id)!} visible={visible} />} />}
  </MapView>;
}

type FrameProps = Props & { controller?: MapController; sidebar: MapSidebarHost; children: ReactNode };

function MapView({ controller, library, downloadOwner, active, children, sidebar }: FrameProps) {
  const [over, setOver] = useState(false);
  const styles = useTreeStyles();
  const { current, open } = useMapImageViewer(controller);
  const webview = useRef<WebView>(null);
  const { fontScale } = useWindowDimensions();
  const dark = useThemeMode() === 'dark', language = useLanguage();
  const prefs = useRef({ dark, fontScale });
  prefs.current = { dark, fontScale };
  const { editor, drop } = useMemo(() => {
    function send(data: unknown) {
      webview.current?.injectJavaScript('window.renderMindMap?.(' + JSON.stringify(data) + ');true;');
    }
    const appearance = () => ({ dark: prefs.current.dark, size: 14 * prefs.current.fontScale, text: displayText });
    const drop = DropArea ? mapFileDrop(data => {
      if (!controller && data.type === 'hint') return sidebar.hint(String(data.key));
      if (!controller && data.type === 'mapDrag') return setOver(!!data.dragging);
      setOver(false);
      send(data);
    }, readBytes, uri => {
      void Files.deleteAsync(uri, { idempotent: true }).catch(() => {});
    }) : undefined;
    const download = (file: ExportFile) => exportMap(downloadOwner, file);
    const files = { library, controller, sidebar, send, text: displayText, download, pick: () => pickFile(),
      nativeDrop: !!drop, readDrop: drop?.readDrop };
    if (!controller) return { drop, editor: librarySession({ files, appearance }) };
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
  }, [controller, library, open, downloadOwner, sidebar]);
  useEffect(() => {
    if (!active || !controller) return;
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      webview.current?.injectJavaScript('window.renderMindMap?.({type:"hardwareBack"});true;');
      return true;
    });
    return () => handler.remove();
  }, [active, controller]);
  const receive = useMapSession(editor, active);
  useEffect(() => drop?.close, [drop]);
  useEffect(() => { if (active) editor.render(); }, [active, editor, dark, language, fontScale]);
  const view = <WebView ref={webview} source={source} originWhitelist={['*']} textZoom={100}
    onShouldStartLoadWithRequest={request => request.url === 'about:blank'}
    allowFileAccess={false} allowUniversalAccessFromFileURLs={false} setSupportMultipleWindows={false}
    onMessage={event => receive(event.nativeEvent.data)} />;
  const content = controller ? view : <View style={styles.page}>
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', opacity: 0, width: 1, height: 1 }}>{view}</View>
    {children}
    {over && <View style={styles.drop} pointerEvents="none">
      <Text style={styles.dropText}>{displayText('client.mindMap.dropMap')}</Text>
    </View>}
  </View>;
  return <>
    {DropArea && drop ? <DropArea style={{ flex: 1 }} rmindLimit={maxRmindBytes} xmindLimit={exchangeFileLimit}
      onMapFileDrop={({ nativeEvent }) => drop.receive(nativeEvent)}>{content}</DropArea> : content}
    {active && controller && current && <ImageViewer key={current.file.hash} {...current.props} autoLoadOriginal
      save={uri => saveImage(uri, previewMime(current.file))} load={async options => {
        await controller.images.original(current.file, options);
        return nativeMapPath(controller.options.scope, current.file.hash);
      }} />}
  </>;
}
