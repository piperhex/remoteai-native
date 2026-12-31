import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { randomUUID } from 'expo-crypto';
import { useFonts } from 'expo-font';
import Feather from '@expo/vector-icons/Feather';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState, useSyncExternalStore } from 'react';
import { Keyboard, PixelRatio, Pressable, StatusBar, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { CliGuiProvider, useCliGui } from '../../vendor/shared/cli-gui/context';
import { cliSidebarThread } from '../../vendor/shared/cli-gui/useCliSidebar';
import { ChatController } from '../../vendor/shared/remote-chat/client/controller';
import type { Thread } from '../../src/chat/types';
import { ChatThreads } from '../../src/chat/ChatThreads';
import { ChatProfileMenu } from '../../src/chat/ChatProfileMenu';
import { ChatOverlay } from '../../src/chat/ChatOverlay';
import { ChatDrawer, type ChatDrawerMethods } from '../../src/chat/ChatDrawer';
import { ChatQuotesProvider } from '../../src/chat/ChatQuotes';
import { useChatDrawerSwipe } from '../../src/chat/useChatDrawerSwipe';
import { PrimaryPagePager } from '../../src/navigation/PrimaryPagePager';
import type { PrimaryPage } from '../../vendor/shared/navigation/pageSwipe';
import { NativeBrowserContext } from '../../src/browser/context';
import { ChatTools } from '../../src/chat/ChatTools';
import { ChatConversation } from '../../src/chat/ChatConversation';
import { useRemoteAgentHub } from '../../vendor/shared/cli-gui/useRemoteAgentHub';
import type { HistoryVersion } from '../../vendor/shared/remote-chat/historySync';
import type { HistoryWindow } from '../../vendor/shared/remote-chat/historyPage';
import { pagedHistoryDelta } from '../../vendor/shared/remote-chat/testing/history';
import { visibleUserContent } from '../../vendor/shared/chat/conversationContext';
import { cliPickerModels } from '../../vendor/shared/cli-gui/modelSelection';
import { createThemedStyles } from '../../src/theme/styles';
import { textMetrics } from '../../src/theme/text';
import { updateThemeMode } from '../../src/theme/store';
import { setInterfaceLanguage } from '../../vendor/shared/localization/interfaceLanguage';
import { createCliFixture } from './cli-gui';
import { createSideChatFixture, voiceNote } from './side-chat';
import { persistentAstra } from '../../vendor/shared/remote-chat/testing/settingsFixture';

setInterfaceLanguage('zh');
const dark = PixelRatio.getFontScale() > 1.15;
updateThemeMode(dark ? 'dark' : 'light');
const fixture = createCliFixture();
fixture.sessions.find(item => item.id === 'gemini-history')!.status = 'running';
const codex: Thread = { id: 'codex-history', name: 'Codex 历史对话', preview: '', cwd: '/project', updatedAt: 1,
  turns: [{ id: 'seed', status: 'completed', items: [
    { type: 'userMessage', id: 'seed-message', content: [{ type: 'text', text: '检查当前项目。' }] },
    { type: 'agentMessage', id: 'seed-response', text: 'Codex 已读取项目说明。' },
  ] }] };
const threads = [codex];
const host = new ChatController(() => ({ start() {}, stop() {},
  request: async <T,>(_method: string, value?: unknown) => {
    const body = value as { operation?: string; known?: HistoryVersion; window?: HistoryWindow; threadId?: string;
      text?: string; cwd?: string };
    if (body?.operation === 'start') {
      const thread = { ...codex, id: 'backing-' + threads.length, cwd: body.cwd ?? '', turns: [] };
      threads.push(thread);
      return { thread } as T;
    }
    const thread = threads.find(item => item.id === body?.threadId) ?? codex;
    if (body?.operation === 'contextSettingsRead') return { capacity: thread.id === codex.id ? 64000 : 128000 } as T;
    if (body?.operation === 'list') return { data: [...threads], nextCursor: null } as T;
    if (body?.operation === 'syncHistory') return pagedHistoryDelta(thread, body.known, body.window) as T;
    if (body?.operation === 'models') return { data: models } as T;
    if (body?.operation === 'send') {
      const id = 'c-' + thread.turns!.length;
      thread.turns = [...thread.turns!, { id, status: 'completed', items: [
        { type: 'userMessage', id: id + '-user', content: visibleUserContent([body.text!]) },
        { type: 'agentMessage', id: id + '-reply', text: 'Codex 已接着完成检查。' },
      ] }];
      return { turn: thread.turns.at(-1) } as T;
    }
    return { data: [], nextCursor: null, thread } as T;
  } }));
Object.assign(host.guiAccounts, fixture.accounts);
host.guiTools.projects.list = async () => [{ cwd: '/project', label: 'Remote AI' }];
host.guiTools.projects.select = async ({ cwd }) => ({
  cwd, label: cwd === '/project' ? 'Remote AI' : cwd.split('/').at(-1)!,
});
const folders = [{ name: 'Projects', path: '/Projects', directory: true }];
host.loadProjectDirectories = async directory => ({ directory, parent: directory === '/Projects' ? '' : null,
  entries: folders.filter(item => item.path.slice(0, item.path.lastIndexOf('/')) === directory), truncated: false });
host.guiTools.projectBrowser.mutate = async request => {
  if (request.action !== 'createFolder') throw new Error('Unsupported fixture operation');
  const entry = { name: request.name, path: request.path + '/' + request.name, directory: true };
  folders.push(entry);
  return entry;
};
const browser = { open() {}, openTab() {}, openResource() {}, close() {},
  visible: false, hasBottomNavigation: false };
const connection = { client: host.guiAccounts, deviceName: 'Office PC', chooseDevice() {} };
const models = cliPickerModels([{ id: 'model-a', label: 'Model A', efforts: [{ id: 'high', label: 'High' }] }]);
if (process.env.EXPO_PUBLIC_SIDE_CHAT_FIXTURE === '1') {
  codex.name = '评审界面改动';
  models[0].displayName = 'GPT-6';
  models.push({ ...models[0], id: 'model-b', model: 'model-b', displayName: 'GPT-6 Mini', isDefault: false,
    defaultReasoningEffort: 'low', supportedReasoningEfforts: [{ reasoningEffort: 'low', description: 'Low' }] });
  models.push(persistentAstra);
  if (dark) models.push(...Array.from({ length: 30 }, (_, index) => ({
    ...models[1], id: 'extra-' + index, model: 'extra-' + index, displayName: 'Test model ' + (index + 1),
  })));
  Object.assign(host, { sideChat: createSideChatFixture(), dictation: {
    prepare: async () => ({ sessionId: 'side-chat-test' }), cancel: async () => {},
    subscribeAccountChange: () => () => {},
    transcribe: async (_id: string, audio: Blob) => {
      if (!audio.size) throw new Error('Missing recording');
      return { text: voiceNote };
    },
  } });
  Object.assign(host.snapshot(), { selected: codex, sideChatSupported: true, sideChatInputs: true,
    sideChatAccess: true });
}
const selection = { model: 'model-a', effort: 'high', access: 'read-only' as const, speed: 'normal' as const };
const readUsage = async () => ({ totalTokens: 125000, estimatedCostUsd: 4.5, primaryRemainingPercent: 80,
  primaryRemainingAggregated: false, providerEstimatedCost: null });
const readMetrics = async () => ({ totalOutputTokens: 0, totalOutputTimeMs: 0, outputRequestCount: 0 });

Object.assign(host, { readUsage, readConversationMetrics: readMetrics });
Object.assign(host.snapshot(), { ready: true, mode: 'direct', threads, models, settings: selection });
const catalog = { skills: [], loaded: true, loading: false, error: '', refresh() {} };

function Screen({ active }: { active: boolean }) {
  const cli = useCliGui()!;
  const [history, setHistory] = useState(false);
  const drawer = useRef<ChatDrawerMethods>(null);
  const swipe = { ...useChatDrawerSwipe(active && !history), enabled: active };
  const state = useSyncExternalStore(host.subscribe, host.snapshot);
  const hub = useRemoteAgentHub(state, host);
  const styles = useStyles();
  const openDrawer = () => { Keyboard.dismiss(); drawer.current?.openDrawer(); };
  const select = (thread: Thread) => {
    const session = cli.state.sessions.find(value => cliSidebarThread(value).id === thread.id);
    if (session) cli.controller.open(session); else { cli.controller.showCodex(); void host.select(thread); }
    drawer.current?.closeDrawer();
  };
  const newChat = () => { cli.controller.newConversation(); host.back(); drawer.current?.closeDrawer(); };
  return <SafeAreaView style={styles.page}>
    <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
    <ChatDrawer ref={drawer} enabled={active} onOpen={() => setHistory(true)}
      onMoving={() => setHistory(true)} onClose={() => setHistory(false)}
      navigation={<ChatThreads state={state} controller={host} newChat={newChat}
      openSearch={() => {}} select={select} active profileMenu={<ChatProfileMenu {...connection}
        guiTools={host.guiTools} email="test@example.test" running={false} ready active />} />}>
    <ChatOverlay>
      <ChatQuotesProvider active={active} enabled scope={hub.draftScope ?? hub.id}>
        <ChatConversation chat={{ state, controller: host, catalog, foreground: true }}
          hub={hub} active={active} selected connection={connection} swipe={swipe}
          drawer={history} openDrawer={openDrawer}
          device={{ deviceId: 'fixture', name: connection.deviceName, platform: 'windows', online: true,
            localProxyRunning: true, lastSeenAt: '', capabilities: [] }}
          tools={<ChatTools client={host.guiTools} active={active} connected cwd={hub.cwd} sideChat={hub.sideChat}
            scope="cli-gui-test" deviceName={connection.deviceName} />} />
      </ChatQuotesProvider>
    </ChatOverlay>
    </ChatDrawer>
  </SafeAreaView>;
}

function Pages() {
  const [page, setPage] = useState<PrimaryPage>('chat');
  const styles = useStyles();
  return <View style={styles.page}>
    <PrimaryPagePager page={page} onChange={setPage}
      pageStyles={{ chat: styles.page, accounts: styles.page, discover: styles.page, settings: styles.page }}
      pages={{ chat: <Screen active={page === 'chat'} />,
        accounts: <Text accessibilityLabel="accounts-page" style={styles.title}>Accounts</Text>,
        discover: <Text style={styles.title}>Discover</Text>, settings: <Text style={styles.title}>Settings</Text> }} />
    {page !== 'chat' && <Pressable accessibilityLabel="chat-tab" onPress={() => setPage('chat')}>
      <Text accessibilityLabel={`active-tab-${page}`} style={styles.text}>{page}</Text>
    </Pressable>}
  </View>;
}

function Fixture() {
  const [fontsReady] = useFonts({ ...Feather.font, ...Ionicons.font });
  return <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider>
    {fontsReady && <NativeBrowserContext.Provider value={browser}>
      <CliGuiProvider transport={fixture.transport} createMessageId={randomUUID}><Pages /></CliGuiProvider>
    </NativeBrowserContext.Provider>}
  </SafeAreaProvider></GestureHandlerRootView>;
}

const useStyles = createThemedStyles(color => ({
  page: { flex: 1, backgroundColor: color('#fff', 'canvas') },
  text: { ...textMetrics(14, 22), color: color('#222', 'ink') },
  title: { ...textMetrics(18, 28), color: color('#222', 'ink') },
}));

registerRootComponent(Fixture);
