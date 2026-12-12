import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { NativeBrowserProvider } from '../../src/browser/NativeBrowserProvider';
import { useNativeBrowser } from '../../src/browser/context';
import { ChatMessages } from '../../src/chat/ChatMessages';
import { useChat } from '../../src/chat/useChat';
import { textMetrics } from '../../src/theme/text';
import { updateThemeMode, useThemeMode } from '../../src/theme/store';
import { setInterfaceLanguage } from '../../vendor/shared/localization/interfaceLanguage';
import { thread } from './chat-retention-controller';

setInterfaceLanguage('zh');
updateThemeMode('light');
const session = { baseUrl: 'http://127.0.0.1:1597', email: 'retention@example.test',
  accessToken: 'fixture', refreshToken: 'fixture' };
const pageUrl = 'data:text/html,<meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<h1>Browser retention test</h1><input value="Saved browser draft">';

function Footer() {
  const browser = useNativeBrowser();
  const mode = useThemeMode();
  return <SafeAreaView edges={['bottom']} style={{ backgroundColor: '#fff' }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-around', padding: 16 }}>
      {[['聊天', () => browser.close()], ['浏览器', () => browser.open(pageUrl)],
        ['主题', () => updateThemeMode(mode === 'light' ? 'dark' : 'light')]].map(([label, action]) =>
        <Pressable key={String(label)} accessibilityRole="button" onPress={action as () => void}>
          <Text style={{ ...textMetrics(14, 22), color: '#17211b' }}>{String(label)}</Text>
        </Pressable>)}
    </View>
  </SafeAreaView>;
}

function Chat({ active }: { active: boolean }) {
  const { controller, state, foreground } = useChat(session, 'fixture-computer', active, true);
  const mode = useThemeMode();
  useEffect(() => { if (state.ready) void controller.select(thread); }, [controller, state.ready]);
  return <SafeAreaView style={{ flex: 1, display: active ? 'flex' : 'none',
    backgroundColor: mode === 'light' ? '#f4f4f4' : '#141414' }}>
    <Text style={{ ...textMetrics(16, 24), padding: 16, color: mode === 'light' ? '#17211b' : '#fff' }}>
      聊天记录保留验证
    </Text>
    <ChatMessages thread={state.selected} active={active && foreground} loading={state.historyLoading} />
  </SafeAreaView>;
}

function App() {
  const [fonts] = useFonts({ ...Ionicons.font, ...MaterialCommunityIcons.font });
  const [browser, setBrowser] = useState(false);
  return <SafeAreaProvider>{fonts && <NativeBrowserProvider scope="chat-retention-fixture"
    active={browser} onActiveChange={setBrowser} footer={<Footer />}>
    <Chat active={!browser} />
  </NativeBrowserProvider>}</SafeAreaProvider>;
}

registerRootComponent(App);
