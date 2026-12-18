import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { useFonts } from 'expo-font';
import Feather from '@expo/vector-icons/Feather';
import { useMemo, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ChatSettings } from '../src/chat/ChatSettings';
import { ChatImageFailure } from '../src/chat/ChatImageFailure';
import { imageSettingsFixture } from '../vendor/shared/remote-chat/testing/imageSettingsFixture';
import { ChatListButton } from '../src/chat/ChatListButton';
import { ChatUsageContext } from '../vendor/shared/remote-chat/ChatUsageContext';
import { useChatUsage } from '../vendor/shared/remote-chat/client/useChatUsage';
import { accountThreads, concurrentAccounts, readAccountUsage } from '../vendor/shared/remote-chat/testing/concurrentAccounts';
import { ComposerModelButton } from '../src/chat/ComposerModelButton';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';
import { initialSettings, settingsCardFixture } from '../vendor/shared/remote-chat/testing/settingsFixture';
import { textMetrics } from '../src/theme/text';
import { t } from '../src/i18n';
import { updateThemeMode } from '../src/theme/store';

setInterfaceLanguage('zh');

function ChatSettingsFixture() {
  const [fontsReady] = useFonts(Feather.font);
  const [open, setOpen] = useState(true);
  const [selection, setSelection] = useState(initialSettings);
  const [threadId, setThreadId] = useState('');
  const [imageCount, setImageCount] = useState(3);
  const images = useMemo(() => imageSettingsFixture(imageCount, !imageCount), [imageCount]);
  const fixture = threadId ? { ...settingsCardFixture, threadId, readUsage: readAccountUsage,
    connection: { ...settingsCardFixture.connection, client: concurrentAccounts } } : settingsCardFixture;
  const usage = useChatUsage(fixture.readUsage, true, fixture.threadId);
  return <ChatUsageContext.Provider value={{ ...usage, visible: true }}>
  <SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: '#f4f4f4', padding: 20 }}>
    <Pressable onPress={() => setOpen(true)} accessibilityRole="button"
      accessibilityLabel={t('client.chat.chatSettings.1e06eb')}>
      <Text style={{ ...textMetrics(20, 30), color: '#17211b' }}>{t('client.chat.chatSettings.1e06eb')}</Text>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={t('client.settings.dark')}
      onPress={() => updateThemeMode('dark')}>
      <Text style={textMetrics(16, 24)}>{t('client.settings.dark')}</Text>
    </Pressable>
    {fontsReady && <ComposerModelButton models={settingsCardFixture.models} selection={selection}
      compact={false} onPress={() => setOpen(true)} />}
    {fontsReady && <ComposerModelButton models={settingsCardFixture.models} selection={selection}
      compact onPress={() => setOpen(true)} />}
    <ChatListButton client={fixture.connection.client} active ready expanded={false} onPress={() => setOpen(true)} />
    {accountThreads.map(id => <Pressable key={id} accessibilityLabel={id} accessibilityRole="button"
      onPress={() => { setThreadId(id); setOpen(true); }}><Text style={textMetrics(16, 32)}>{id}</Text></Pressable>)}
    {[0, 1, 3, 24].map(count => <Pressable key={count} accessibilityRole="button"
      onPress={() => { setImageCount(count); setOpen(true); }}>
      <Text style={textMetrics(16, 32)}>{t('client.imageGeneration.title')} {count}</Text>
    </Pressable>)}
    <ChatImageFailure item={{ id: 'test', type: 'imageGeneration', status: 'failed', imageFailure: 'limit' }} />
    {open && fontsReady && <ChatSettings {...fixture} connection={{ ...fixture.connection, images }}
      models={imageCount === 1
        ? fixture.models.map(model => ({ ...model, inputModalities: ['text'] })) : fixture.models}
      selection={selection} usageActive
      updateSettings={async patch => setSelection(current => ({ ...current, ...patch }))}
      onClose={() => setOpen(false)} />}
  </SafeAreaView></SafeAreaProvider></ChatUsageContext.Provider>;
}

registerRootComponent(ChatSettingsFixture);
