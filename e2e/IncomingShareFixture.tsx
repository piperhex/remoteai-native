import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { Ionicons, Feather } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { LoungeController } from '../vendor/shared/lounge/controller';
import type { LoungeDraft } from '../vendor/shared/lounge/types';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';
import { DiscoveryPage } from '../src/discovery/DiscoveryPage';
import { AppToastHost } from '../src/components/AppToast';
import { t } from '../src/i18n';
import { nativeLoungeRuntime } from '../src/lounge/useNativeLounge';
import { nativeLoungeSync } from '../src/lounge/syncTransport';
import { useLoungeStyles } from '../src/lounge/styles';
import { ChatComposer } from '../src/chat/ChatComposer';
import { ChatOverlay } from '../src/chat/ChatOverlay';
import { initialSettings, settingsFixture } from '../vendor/shared/remote-chat/testing/settingsFixture';
import { IncomingShareProvider } from '../src/incoming/IncomingShareProvider';

setInterfaceLanguage('zh');
class FixtureLounge extends LoungeController {
  async send(draft: LoungeDraft) {
    const prepared = this.attachments.prepare(draft);
    if (!prepared.attachments?.length) throw new Error('invalid fixture send');
    for (const file of draft.files ?? []) {
      if (!await file.read(0, Math.min(3, file.size))) throw new Error('unreadable fixture');
    }
  }
}
const controller = new FixtureLounge({ baseUrl: 'http://127.0.0.1:1', sync: nativeLoungeSync,
  authorize: async () => { throw new Error('fixture-offline'); } }, nativeLoungeRuntime);
controller.attachments.ready(true);
const state = { ...controller.snapshot(), status: 'connected' as const, directAvailable: true,
  contacts: [{ direct: true, user: { id: 'tester', account: 'lin', nickname: '小林' } }] };

function Draft() {
  const styles = useLoungeStyles();
  return <ChatOverlay><View style={styles.page}>
    <View style={styles.header}><Text style={styles.title}>{t('client.agentHub.title')}</Text></View>
    <View style={styles.spacer} />
    <ChatComposer {...settingsFixture} selection={initialSettings} active ready usageActive={false} incomingMode="relay"
      settingsBusy={false} settingsError="" sending={false} running={false} updateSettings={async () => {}}
      send={async () => true} interrupt={async () => {}} compacting={false} compactReason={null} compact={async () => true}
      cwd="/fixture" catalog={{ skills: [], loaded: true, loading: false, error: '', refresh() {} }}
      loadCatalog={async () => ({ data: [] })}
      loadFiles={async () => ({ directory: '/', entries: [], parent: null, truncated: false })}
      loadConversations={async () => ({ data: [], nextCursor: null })} />
  </View></ChatOverlay>;
}
function Fixture() {
  const [agent, setAgent] = useState(false);
  const [fonts] = useFonts({ ...Feather.font, ...Ionicons.font });
  if (!fonts) return null;
  return <SafeAreaProvider><SafeAreaView style={{ flex: 1 }}>
    <IncomingShareProvider lounge={{ state, controller }} openAgent={() => setAgent(true)}>
      {agent ? <Draft /> : <DiscoveryPage onOpen={() => {}} />}
    </IncomingShareProvider><AppToastHost />
  </SafeAreaView></SafeAreaProvider>;
}
registerRootComponent(Fixture);
