import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { useEffect, useSyncExternalStore } from 'react';
import { Linking } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ChatMessages } from '../../src/chat/ChatMessages';
import { NativeDetailContext } from '../../src/chat/ChatDeferredDetails';
import { ChatQuotesProvider } from '../../src/chat/ChatQuotes';
import { updateThemeMode } from '../../src/theme/store';
import { ThemeStatusBar } from '../../src/theme/ThemeStatusBar';
import { setInterfaceLanguage } from '../../vendor/shared/localization/interfaceLanguage';
import { ChatController } from '../../vendor/shared/remote-chat/client/controller';
import type { HistoryWindow } from '../../vendor/shared/remote-chat/historyPage';
import type { HistoryVersion } from '../../vendor/shared/remote-chat/historySync';
import { basicChatHandshake } from '../../vendor/shared/remote-chat/testing/handshake';
import { denseHistory, liveReply, multiTurnHistory } from '../../vendor/shared/remote-chat/testing/denseHistory';
import { boundedHistoryDelta } from '../../vendor/shared/remote-chat/testing/history';

setInterfaceLanguage('zh');
updateThemeMode('light');
const { turns: _turns, ...summary } = denseHistory;
const history = Linking.getInitialURL().then(url => url === 'history-test://turns' ? multiTurnHistory() : denseHistory);
let listener: ReturnType<typeof Linking.addEventListener> | undefined;
const controller = new ChatController(events => ({
  start: () => {
    listener = Linking.addEventListener('url', ({ url }) => {
      if (url === 'history-test://reply') events.event(liveReply);
    });
    events.mode('relay');
    events.ready();
  },
  stop() { listener?.remove(); },
  request: async <T,>(method: string, body?: {
    operation?: string; known?: HistoryVersion; window?: HistoryWindow;
  }) => {
    if (method === 'connect') return basicChatHandshake as T;
    if (body?.operation !== 'syncHistory') return { data: [summary], nextCursor: null } as T;
    await new Promise(resolve => setTimeout(resolve, 150));
    return boundedHistoryDelta(await history, body.known, body.window) as T;
  },
}));
controller.deferProcessDetails = true;

function HistoryContinuity() {
  const [fonts] = useFonts(Ionicons.font);
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot);
  useEffect(() => { controller.start(); return () => controller.stop(); }, []);
  useEffect(() => { if (state.ready) void controller.select(summary); }, [state.ready]);
  return <SafeAreaProvider><ThemeStatusBar /><SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
    <ChatQuotesProvider scope="continuity" active enabled>
      <NativeDetailContext.Provider value={controller}>
        {fonts && <ChatMessages thread={state.olderView?.display ?? state.olderView?.thread ?? state.selected}
          loading={state.historyLoading}
          loadingMore={state.historyLoadingMore} hasMore={state.olderView?.page.hasMore ?? state.historyHasMore}
          loadOlder={() => controller.loadOlder()} historyLoad={state.historyLoad}
          onHistoryScroll={controller.onHistoryScroll}
          hasNewer={Boolean(state.olderView)} loadNewer={controller.loadNewer} showLatest={controller.showLatest} />}
      </NativeDetailContext.Provider>
    </ChatQuotesProvider>
  </SafeAreaView></SafeAreaProvider>;
}

registerRootComponent(HistoryContinuity);
