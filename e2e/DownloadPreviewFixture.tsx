import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { useContext, useEffect, useState } from 'react';
import { Button, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { NativeBrowserContext } from '../src/browser/context';
import { NativeBrowserProvider } from '../src/browser/NativeBrowserProvider';
import { DownloadManagerPage } from '../src/downloads/DownloadManagerPage';
import { downloadManager, downloadOwner } from '../src/downloads/manager';
import { updateThemeMode, useThemeColor } from '../src/theme/store';
import { ThemeStatusBar } from '../src/theme/ThemeStatusBar';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';
import type { AuthSession } from '../src/types';

setInterfaceLanguage('zh');
const session: AuthSession = { baseUrl: 'https://download.test', email: 'pdf@download.test',
  accessToken: 'fixture', refreshToken: 'fixture' };
const owner = downloadOwner(session);
const origin = 'http://127.0.0.1:18439';

function Actions() {
  const browser = useContext(NativeBrowserContext);
  const [downloads, setDownloads] = useState(false);
  useEffect(() => { void downloadManager.initialize(); }, []);
  if (downloads) return <DownloadManagerPage session={session} onBack={() => setDownloads(false)} />;
  return <View>
    <Button title="打开网页" onPress={() => browser?.openTab(origin + '/')} />
    <Button title="下载管理" onPress={() => setDownloads(true)} />
    <Button title="浅色" onPress={() => updateThemeMode('light')} />
    <Button title="深色" onPress={() => updateThemeMode('dark')} />
  </View>;
}

function DownloadPreviewFixture() {
  const [fonts] = useFonts({ ...Ionicons.font, ...Feather.font, ...MaterialCommunityIcons.font });
  const color = useThemeColor();
  return <SafeAreaProvider><ThemeStatusBar />
    <SafeAreaView style={{ flex: 1, backgroundColor: color('#ffffff', 'surface') }}>
      {fonts && <NativeBrowserProvider scope={owner} returnAtStart><Actions /></NativeBrowserProvider>}
    </SafeAreaView>
  </SafeAreaProvider>;
}

registerRootComponent(DownloadPreviewFixture);
