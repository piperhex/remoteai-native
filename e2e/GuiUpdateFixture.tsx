import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ChatProfileMenu } from '../src/chat/ChatProfileMenu';
import { updateThemeMode } from '../src/theme/store';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';
import { createGuiToolsClient } from '../vendor/shared/remote-chat/guiTools';
import type { GuiAccountsClient } from '../vendor/shared/remote-chat/guiAccounts';

setInterfaceLanguage('zh');
updateThemeMode('light');

const accounts: GuiAccountsClient = {
  read: async () => ({ selection: { kind: 'none' }, choices: [], running: true }),
  select: async selection => selection, subscribe: () => () => {},
};
const tools = createGuiToolsClient(async <T,>(body: object): Promise<T> => {
  if (!('operation' in body) || body.operation !== 'guiCliStatus') throw new Error('Unexpected update request');
  const version = '0.155.0';
  return { version, policy: { mode: 'pinned', version }, release: null,
    installing: false, progress: null, error: '' } as T;
});

function GuiUpdateFixture() {
  const [loaded] = useFonts({ ...Feather.font, ...Ionicons.font, ...MaterialCommunityIcons.font });
  if (!loaded) return null;
  return <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider>
    <SafeAreaView style={{ flex: 1, padding: 20, alignItems: 'flex-start' }}>
      <ChatProfileMenu client={accounts} guiTools={tools} ready active running={false}
        deviceName="我的电脑" email="test@example.test" chooseDevice={() => {}} />
    </SafeAreaView>
  </SafeAreaProvider></GestureHandlerRootView>;
}

registerRootComponent(GuiUpdateFixture);
