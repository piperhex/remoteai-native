import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { useFonts } from 'expo-font';
import Feather from '@expo/vector-icons/Feather';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Linking, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { createMobileProjectPickerFixture } from '../vendor/shared/testing/mobileProjectPickerFixture';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';
import { ChatProjectSwitch } from '../src/chat/ChatProjectSwitch';
import { updateThemeMode, useThemeColor, useThemeMode } from '../src/theme/store';
import { textMetrics } from '../src/theme/text';
import { t } from '../src/i18n';

setInterfaceLanguage('zh');
updateThemeMode('dark');
function ProjectPickerFixture() {
  const [{ controller, fixture }] = useState(createMobileProjectPickerFixture);
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot);
  const mode = useThemeMode();
  const color = useThemeColor();
  const [fontsReady] = useFonts(Feather.font);
  const [draft, setDraft] = useState('保留这条尚未发送的消息');
  const [scenario, setScenario] = useState('');
  useEffect(() => {
    const configure = (url: string | null) => {
      const connection = url?.match(/^project-picker:\/\/connection\/(online|offline)$/);
      if (connection) return fixture.setReady(connection[1] === 'online');
      const params = url?.match(/^project-picker:\/\/(dark|light)\/(idle|running|sibling|other|draft)$/);
      if (!params) return;
      updateThemeMode(params[1] === 'light' ? 'light' : 'dark');
      setScenario(params[2]);
    };
    const subscription = Linking.addEventListener('url', event => configure(event.url));
    void Linking.getInitialURL().then(configure);
    return () => subscription.remove();
  }, [fixture]);
  const project = state.threads[0];
  const selected = { ...project, status: { type: scenario === 'running' ? 'active' : 'idle' } };
  const sibling = { ...project, id: 'sibling', status: { type: 'active' },
    cwd: scenario === 'sibling' ? project.cwd : '/elsewhere' };
  const chat = !scenario || scenario === 'draft' ? state : { ...state, selected, draftProject: null,
    threads: scenario === 'other' || scenario === 'sibling' ? [selected, sibling] : [selected] };
  return <SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: color('#fff', 'surface') }}>
    <View style={{ flex: 1, justifyContent: 'flex-end', padding: 16, gap: 16 }}>
      {!scenario && <Pressable accessibilityRole="button" accessibilityLabel={t('client.settings.light')}
        onPress={() => updateThemeMode(mode === 'dark' ? 'light' : 'dark')}>
        <Text style={{ ...textMetrics(14, 22), color: color('#13231c', 'ink') }}>{t('client.settings.light')}</Text>
      </Pressable>}
      {fontsReady && <ChatProjectSwitch state={chat} controller={controller} active />}
      <TextInput accessibilityLabel={t('client.chat.chatMessage')} value={draft} onChangeText={setDraft}
        style={{ ...textMetrics(14, 22), color: color('#13231c', 'ink'), borderWidth: 1,
          borderColor: color('#dce6e0', 'border'), borderRadius: 12, padding: 12 }} />
    </View>
  </SafeAreaView></SafeAreaProvider>;
}
registerRootComponent(ProjectPickerFixture);
