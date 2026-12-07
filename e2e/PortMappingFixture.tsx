import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { useFonts } from 'expo-font';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { BackHandler, Pressable, StatusBar, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Storage from 'expo-sqlite/kv-store';
import { DeviceMappingProvider } from '../vendor/shared/port-mapping/deviceRegistry';
import { mappingFixture } from '../vendor/shared/port-mapping/testing/fixture';
import { createBrowserMappingTunnel } from '../src/portMapping/browserRoutes';
import { DiscoveryPage } from '../src/discovery/DiscoveryPage';
import { PortMappingPage } from '../src/portMapping/PortMappingPage';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';
import { textMetrics } from '../src/theme/text';
import { updateThemeMode, useThemeColor } from '../src/theme/store';
import type { RemoteDevice } from '../src/types';
import { NativeBrowserProvider } from '../src/browser/NativeBrowserProvider';
import { useNativeBrowser } from '../src/browser/context';
import { t } from '../src/i18n';
import { activateSession, beginLogin, clearSession } from '../src/api/sessionStore';
import { bookmarkFixture, updatePcBookmark } from './BrowserBookmarksFixture';

setInterfaceLanguage('zh');
const devices = [
  { deviceId: 'one', name: '办公电脑', online: true },
  { deviceId: 'two', name: '家用电脑', online: true },
] as RemoteDevice[];
const seededMappings = [{ id: 'browser-fixture', remotePort: 8306, localPort: 18306, protocol: 'tcp' }];
const defaults = new Map([
  ['codex-port-forwarding:one', JSON.stringify(seededMappings)],
  ['codex-port-mapping-enabled:one', JSON.stringify(['browser-fixture'])],
  ['fixture-cloud:one', JSON.stringify({ revision: 0, mappings: seededMappings })],
]);
const fixture = mappingFixture({
  storage: { getItem: key => Storage.getItemSync(`hub-fixture:${key}`)
    ?? defaults.get(key) ?? null,
    setItem: (key, value) => Storage.setItemSync(`hub-fixture:${key}`, value) },
  createTunnel: createBrowserMappingTunnel,
});

function BrowserFixtureEntry() {
  const browser = useNativeBrowser();
  return <Pressable onPress={() => browser.open()} accessibilityRole="button">
    <Text style={textMetrics(14, 22)}>{t('client.configLabels.browser')}</Text>
  </Pressable>;
}

function BrowserFixtureFooter() {
  const browser = useNativeBrowser();
  if (!browser.visible) return null;
  return <Pressable onPress={browser.close} accessibilityRole="button" style={{ padding: 12 }}>
    <Text style={textMetrics(14, 22)}>Return to fixture</Text>
  </Pressable>;
}

function PortMappingFixture() {
  const color = useThemeColor();
  const [fonts] = useFonts(Ionicons.font);
  const [page, setPage] = useState('discover');
  const [session, setSession] = useState<import('../src/types').AuthSession>();
  const login = async () => {
    const next = { baseUrl: 'http://127.0.0.1:18467', email: 'fixture@example.test',
      accessToken: 'fixture-member', refreshToken: 'fixture-refresh' };
    await activateSession(next, beginLogin()); setSession(next);
  };
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { setPage('discover'); return true; });
    return () => listener.remove();
  }, []);
  return <SafeAreaProvider>
    <DeviceMappingProvider registry={fixture.registry} deviceIds={devices.map(device => device.deviceId)}>
    <NativeBrowserProvider scope="browser-fixture" baseUrl="http://127.0.0.1:18467" session={session}
      channel={bookmarkFixture} devices={devices}
      footer={<BrowserFixtureFooter />}>
    <SafeAreaView style={{ flex: 1, backgroundColor: color('#f8fafc', 'canvas') }}>
    <StatusBar barStyle="dark-content" backgroundColor="#f8fafc" />
      {fonts && (page === 'port-mappings'
        ? <PortMappingPage devices={devices} onBack={() => setPage('discover')} />
        : <DiscoveryPage onOpen={setPage} />)}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, padding: 8 }}>
        <BrowserFixtureEntry />
        <Pressable onPress={session ? () => { void clearSession(); setSession(undefined); } : login}>
          <Text style={textMetrics(14, 22)}>{session ? 'Sign out fixture' : 'Sign in fixture'}</Text></Pressable>
        <Pressable onPress={updatePcBookmark}><Text style={textMetrics(14, 22)}>PC update</Text></Pressable>
        <Pressable onPress={() => fixture.controls.forEach(control => control.ready(false))}>
          <Text style={textMetrics(14, 22)}>Disconnect fixture</Text></Pressable>
        <Pressable onPress={() => fixture.controls.forEach(control => control.ready(true))}>
          <Text style={textMetrics(14, 22)}>Reconnect fixture</Text></Pressable>
        <Pressable onPress={() => setInterfaceLanguage('en')}>
          <Text style={textMetrics(14, 22)}>English</Text></Pressable>
        <Pressable onPress={() => updateThemeMode('dark')}>
          <Text style={textMetrics(14, 22)}>Dark</Text></Pressable>
        <Pressable onPress={() => updateThemeMode('light')}>
          <Text style={textMetrics(14, 22)}>Light</Text></Pressable>
      </View>
  </SafeAreaView></NativeBrowserProvider></DeviceMappingProvider></SafeAreaProvider>;
}
registerRootComponent(PortMappingFixture);
