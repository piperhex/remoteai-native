import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { useFonts } from 'expo-font';
import { Ionicons } from '@expo/vector-icons';
import { useLayoutEffect, useMemo, useState } from 'react';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar, useWindowDimensions } from 'react-native';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';
import { remotePortClient, remotePortSource } from '../vendor/shared/port-manager/protocol';
import { portFixture } from '../vendor/shared/testing/portFixture';
import { DiscoveryPage } from '../src/discovery/DiscoveryPage';
import { PortsPage } from '../src/discovery/PortsPage';
import { updateThemeMode } from '../src/theme/store';
import type { RemoteDevice } from '../src/types';

const devices: RemoteDevice[] = [
  { deviceId: 'computer', name: 'Office PC', online: true },
  { deviceId: 'offline', name: 'Home PC', online: false },
  { deviceId: 'legacy', name: 'Laptop', online: true },
].map(device => ({ ...device, platform: 'Windows', capabilities: [], lastSeenAt: '', localProxyRunning: false }));

setInterfaceLanguage('zh');

function PortManagerFixture() {
  const [open, setOpen] = useState(false);
  const [selected, choose] = useState(devices[0].deviceId);
  const [fonts] = useFonts(Ionicons.font);
  const { fontScale } = useWindowDimensions();
  const dark = fontScale > 1.1;
  useLayoutEffect(() => updateThemeMode(dark ? 'dark' : 'light'), [dark]);
  const client = useMemo(() => {
    const reply = portFixture();
    return remotePortClient(async <T,>(input: object) => reply({ ...input }) as T);
  }, [selected]);
  const device = devices.find(item => item.deviceId === selected);
  const source = remotePortSource(device, { ready: true, portManagerSupported: selected !== 'legacy' }, client);
  if (!fonts) return null;
  const backgroundColor = dark ? '#1b201e' : '#fff';
  return <SafeAreaProvider>
    <SafeAreaView style={{ flex: 1, backgroundColor }}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={backgroundColor} />
      {open ? <PortsPage key={selected} device={device} devices={devices} source={source}
        chooseDevice={choose} onBack={() => setOpen(false)} /> :
        <DiscoveryPage onOpen={page => setOpen(page === 'ports')} />}
    </SafeAreaView>
  </SafeAreaProvider>;
}

registerRootComponent(PortManagerFixture);
