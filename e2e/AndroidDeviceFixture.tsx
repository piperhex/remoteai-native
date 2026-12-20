import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { useEffect, useState, type ComponentProps } from 'react';
import { Button, KeyboardAvoidingView, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { ChatComposer } from '../src/chat/ChatComposer';
import { ChatOverlay } from '../src/chat/ChatOverlay';
import { AndroidDeviceProvider } from '../src/androidDevice/AndroidDeviceProvider';
import { useDeviceAccess } from '../src/androidDevice/bridge';
import { activateSession, clearSession, sessionEpoch } from '../src/api/sessionStore';
import { SettingsPage } from '../src/settings/SettingsPage';
import { updateThemeMode, useThemeColor, useThemeMode } from '../src/theme/store';
import { textMetrics } from '../src/theme/text';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';
import { androidDeviceFixtures, remoteComputerFixtures } from '../vendor/shared/testing/remoteComputers';
import { testModels } from '../vendor/shared/conversation/testing/models';
import type { AuthSession } from '../src/types';

setInterfaceLanguage('zh');
const session: AuthSession = { baseUrl: 'http://127.0.0.1:15437', email: 'android@example.test',
  accessToken: 'local-fixture', refreshToken: 'local-refresh' };
const snapshot = {};
const lounge = { subscribe: () => () => {}, snapshot: () => snapshot };
const noop = () => {};
const props: Omit<ComponentProps<typeof ChatComposer>, 'send'> = {
  models: testModels, selection: { model: 'gpt-test', effort: 'high', access: 'workspace-write' as const },
  threadId: 'android-device-fixture', active: true, ready: true, sending: false, running: false,
  settingsBusy: false, settingsError: '', compacting: false, compactReason: null, cwd: '/project',
  updateSettings: async () => {}, refreshModels: async () => {}, interrupt: async () => {}, compact: async () => true,
  contextSettings: { read: async () => ({ capacity: null }),
    write: async (_id: string, value: { capacity: number | null }) => value },
  catalog: { skills: [], loaded: true, loading: false, error: '', refresh: noop },
  loadFiles: async () => ({ directory: '/project', parent: null, entries: [], truncated: false }),
  loadCatalog: async () => ({ data: [], plugins: [] }),
  loadConversations: async () => ({ data: [], nextCursor: null }),
  readUsage: async () => ({ totalTokens: 0, estimatedCostUsd: 0, primaryRemainingPercent: null,
    primaryRemainingAggregated: false, providerEstimatedCost: null }),
  readConversationMetrics: async () => ({ totalOutputTokens: 0, totalOutputTimeMs: 0, outputRequestCount: 0 }),
  usageActive: false,
  connection: { deviceName: 'Fixture PC', chooseDevice: noop, client: {
    read: async () => ({ running: true, choices: [], selection: { kind: 'none' as const } }),
    select: async selection => selection, subscribe: () => noop,
  } },
};


function Chat() {
  const { deviceId } = useDeviceAccess();
  const [sent, setSent] = useState('');
  const color = useThemeColor();
  return <KeyboardAvoidingView style={{ flex: 1 }}>
    <Text accessibilityLabel="sent" style={{ ...textMetrics(12, 18), color: color('#777', 'muted') }}>{sent}</Text>
    <ChatOverlay><View style={{ flex: 1, justifyContent: 'flex-end' }}>
      <ChatComposer {...props} loadComputers={async () => [
        { ...androidDeviceFixtures[0], deviceId: deviceId || 'phone-basic' },
        ...androidDeviceFixtures.slice(1), ...remoteComputerFixtures,
      ]} send={async input => { setSent(JSON.stringify(input.attachments)); return true; }} />
    </View></ChatOverlay>
  </KeyboardAvoidingView>;
}

function Fixture() {
  const [fonts] = useFonts({ ...Feather.font, ...Ionicons.font });
  const [chat, setChat] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const dark = useThemeMode() === 'dark';
  const color = useThemeColor();
  useEffect(() => {
    void activateSession(session, sessionEpoch()).then(() => setSignedIn(true));
  }, []);
  return <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider>
    <SafeAreaView style={{ flex: 1, backgroundColor: color('#f5f6f8', 'canvas') }}>
      {fonts && signedIn && <AndroidDeviceProvider session={session}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
          <Button title={chat ? 'Settings' : '#@'} onPress={() => setChat(!chat)} />
          <Button title={dark ? 'Light' : 'Dark'} onPress={() => updateThemeMode(dark ? 'light' : 'dark')} />
          <Button title="EN" onPress={() => setInterfaceLanguage('en')} />
          <Button title="ZH" onPress={() => setInterfaceLanguage('zh')} />
        </View>
        {chat ? <Chat /> : <SettingsPage session={session} profile={null} globalRefreshMinutes={5}
          onGlobalRefreshMinutesChange={async () => {}} onOpenAbout={noop} onOpenAdmin={noop}
          onLogout={() => { void clearSession(); setSignedIn(false); }}
          totpManager={{ cloudSyncEnabled: false } as ComponentProps<typeof SettingsPage>['totpManager']}
          loungeController={lounge as unknown as ComponentProps<typeof SettingsPage>['loungeController']} />}
      </AndroidDeviceProvider>}
    </SafeAreaView>
  </SafeAreaProvider></GestureHandlerRootView>;
}
registerRootComponent(Fixture);
