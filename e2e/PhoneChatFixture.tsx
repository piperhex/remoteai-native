import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { Ionicons, Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { useEffect, useState } from 'react';
import { Linking, StatusBar } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ChatPage } from '../src/chat/ChatPage';
import { NativeBrowserProvider } from '../src/browser/NativeBrowserProvider';
import { MappingProvider } from '../src/portMapping/MappingProvider';
import { ProjectBrowserWindowHost } from '../src/chat/ProjectBrowserWindow';
import { RemoteDesktopWindowHost } from '../src/chat/desktop/RemoteDesktopWindow';
import { DownloadedFileProvider } from '../vendor/shared/chat/DownloadedFileContext';
import { downloadOwner } from '../src/downloads/manager';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';
import { androidDeviceFixtures } from '../vendor/shared/testing/remoteComputers';
import { updateThemeMode, useThemeColor, useThemeMode } from '../src/theme/store';
import { activateSession, sessionEpoch } from '../src/api/sessionStore';
import type { AuthSession, RemoteDevice } from '../src/types';

setInterfaceLanguage('zh');
updateThemeMode('light');
const session: AuthSession = { baseUrl: 'http://127.0.0.1:15438', email: 'mobile-test@example.test',
  accessToken: 'local-test-token', refreshToken: 'local-test-refresh' };
const workstation: RemoteDevice = { deviceId: 'computer', name: '我的工作电脑', platform: 'Windows', online: true,
  localProxyRunning: false, capabilities: [], lastSeenAt: '2026-11-05T00:00:00Z' };
const devices = [workstation, { ...workstation, deviceId: 'laptop', name: '另一台电脑', platform: 'darwin' },
  { ...workstation, deviceId: 'offline', name: '备用电脑', online: false }];
const overflow = devices.concat(Array.from({ length: 22 }, (_, index) =>
  ({ ...workstation, deviceId: 'pc-' + index, name: '工作电脑 ' + (index + 1) })));

function PhoneChatFixture() {
  const [fonts] = useFonts({ ...Ionicons.font, ...Feather.font, ...MaterialCommunityIcons.font });
  const [authenticated, setAuthenticated] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const color = useThemeColor();
  const dark = useThemeMode() === 'dark';
  useEffect(() => {
    // Explicit fixture intents change appearance and list size without drawing test controls over the app.
    const configure = (url: string | null) => {
      const match = url?.match(/^phone-chat-fixture:\/\/(light|dark)\/(short|long)\/(zh|en)$/);
      if (!match) return;
      updateThemeMode(match[1] === 'dark' ? 'dark' : 'light');
      setExpanded(match[2] === 'long');
      setInterfaceLanguage(match[3] === 'en' ? 'en' : 'zh');
    };
    const subscription = Linking.addEventListener('url', event => configure(event.url));
    void Linking.getInitialURL().then(configure);
    void activateSession(session, sessionEpoch()).then(() => setAuthenticated(true)).catch(console.error);
    return () => subscription.remove();
  }, []);
  return <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider>
    <SafeAreaView style={{ flex: 1, backgroundColor: color('#fff', 'surface') }}>
      <StatusBar backgroundColor={color('#fff', 'surface')} barStyle={dark ? 'light-content' : 'dark-content'} />
      {fonts && authenticated && <ProjectBrowserWindowHost><RemoteDesktopWindowHost>
        <MappingProvider session={session} devices={devices}>
          <DownloadedFileProvider owner={downloadOwner(session)}>
            <NativeBrowserProvider scope="phone-chat-fixture">
              <ChatPage session={session} devices={expanded ? overflow : devices} devicesLoaded
                phones={androidDeviceFixtures} active notification={null} notificationError=""
                notificationHandled={() => {}}
                tokenSummary={false} closeTokenSummary={() => {}} />
            </NativeBrowserProvider>
          </DownloadedFileProvider>
        </MappingProvider>
      </RemoteDesktopWindowHost></ProjectBrowserWindowHost>}
    </SafeAreaView>
  </SafeAreaProvider></GestureHandlerRootView>;
}

registerRootComponent(PhoneChatFixture);
