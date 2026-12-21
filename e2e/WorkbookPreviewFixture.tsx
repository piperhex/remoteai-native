import 'react-native-gesture-handler';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { registerRootComponent } from 'expo';
import { Asset } from 'expo-asset';
import { randomUUID } from 'expo-crypto';
import { EncodingType, readAsStringAsync } from 'expo-file-system';
import { useFonts } from 'expo-font';
import { fromByteArray, toByteArray } from 'base64-js';
import { useEffect, useState } from 'react';
import { PixelRatio, Pressable, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { NativeBrowserProvider } from '../src/browser/NativeBrowserProvider';
import { ChatFileProvider } from '../src/chat/ChatFilePreview';
import { ChatMarkdown } from '../src/chat/Markdown';
import { useStyles } from '../src/chat/styles';
import { downloadManager } from '../src/downloads/manager';
import { updateThemeMode } from '../src/theme/store';
import { textMetrics } from '../src/theme/text';
import { nativeWorkbookDatabase } from '../src/workbooks/database';
import { nativeWorkbookFiles } from '../src/workbooks/storage';
import { WorkbooksPage } from '../src/workbooks/WorkbooksPage';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';
import type { FileClient } from '../vendor/shared/remote-chat/fileDownload';
import { WorkbookLibrary } from '../vendor/shared/workbooks/library';
import { recentScope } from '../vendor/shared/workbooks/recent';
import { localStore } from '../vendor/shared/workbooks/store';
import { RecentWorkbooksContext } from '../vendor/shared/workbooks/useWorkbookPreview';
import { workbookMime } from '../vendor/shared/workbooks/format';
import { browserDownloadClient } from './chatBrowserDownloads';

const scope = 'workbook-preview-fixture';
const name = '月度绩效系数打分表（2025版） -12月.xlsx';
const message = '已生成 **2026 年 12 月绩效表**，并填写了 2027 年 1 月工作计划。\n\n'
  + ':codex-file-citation{path="D:/项目资料/周报/1.绩效/' + name + '" artifact_kind="workbook" purpose="output"}\n\n'
  + '已保留原表结构和格式，领导评分留空待评。';
const data = new Map<string, Uint8Array>();
const files: FileClient = {
  async open() {
    const asset = Asset.fromModule(require('../vendor/apps/desktop/e2e/fixtures/regional-sales.xlsx'));
    await asset.downloadAsync();
    const bytes = toByteArray(await readAsStringAsync(asset.localUri!, { encoding: EncodingType.Base64 }));
    const id = randomUUID();
    data.set(id, bytes);
    return { id, name, size: bytes.length, mimeType: workbookMime };
  },
  read: async ({ id, offset, length }) => ({
    offset, data: fromByteArray(data.get(id)!.subarray(offset, offset + length)),
  }),
  close: async (_thread, id) => { data.delete(id); },
};
const unavailable = async () => { throw new Error('Expected the binary workbook transport'); };
const library = new WorkbookLibrary({ scope, randomId: randomUUID, files: nativeWorkbookFiles(scope),
  store: localStore(nativeWorkbookDatabase(scope)), recentDb: nativeWorkbookDatabase(recentScope(scope)) });

setInterfaceLanguage('zh');
updateThemeMode(PixelRatio.getFontScale() > 1.1 ? 'dark' : 'light');

function Fixture() {
  const [fonts] = useFonts({ ...Feather.font, ...Ionicons.font, ...MaterialCommunityIcons.font });
  const [page, setPage] = useState(0);
  const styles = useStyles();
  useEffect(() => {
    downloadManager.bind({ owner: scope, deviceId: 'fixture-pc', deviceName: 'PC',
      ready: true, mode: 'relay', windowSize: 1, threadId: 'fixture', client: browserDownloadClient, files });
    return () => downloadManager.unbind(files);
  }, []);
  const footer = <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
    {['聊天', '表格', '浏览器'].map((label, index) => <Pressable key={label} accessibilityRole="button"
      onPress={() => setPage(index)} style={{ padding: 12 }}>
      <Text style={[styles.subtitle, textMetrics(14, 22)]}>{label}</Text>
    </Pressable>)}
  </View>;
  return <SafeAreaProvider>{fonts && <SafeAreaView style={styles.page}>
    <RecentWorkbooksContext.Provider value={library.recents}>
      <NativeBrowserProvider scope={scope} active={page === 2} onActiveChange={open => setPage(open ? 2 : 0)}
        footer={footer}>
        <View style={[styles.fill, { padding: 16 }, page === 1 && styles.hidden]}>
          <ChatFileProvider ready active={page === 0} threadId="fixture" files={files}
            videos={{ ...files, open: unavailable }} load={unavailable}>
            <ChatMarkdown text={message} />
          </ChatFileProvider>
        </View>
        {page === 1 && <WorkbooksPage library={library} onBack={() => setPage(0)} onEditingChange={() => {}} />}
      </NativeBrowserProvider>
    </RecentWorkbooksContext.Provider>
  </SafeAreaView>}</SafeAreaProvider>;
}
registerRootComponent(Fixture);
