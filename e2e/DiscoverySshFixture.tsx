import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { useEffect, useMemo, useState } from 'react';
import { Button, Linking, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import type { GuiToolsClient } from '../vendor/shared/remote-chat/guiTools';
import type { TerminalEvent, TerminalInfo } from '../vendor/shared/terminal/types';
import type { MobileSshHost } from '../vendor/shared/terminal/useSshDiscovery';
import { useSshHostRegistry } from '../vendor/shared/terminal/useSshHostRegistry';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';
import { NativeBrowserProvider } from '../src/browser/NativeBrowserProvider';
import { DiscoveryPage } from '../src/discovery/DiscoveryPage';
import { SshPage } from '../src/discovery/SshPage';
import { BottomNavigation } from '../src/discovery/BottomNavigation';
import { PrimaryPagePager } from '../src/navigation/PrimaryPagePager';
import { updateThemeMode, useThemeColor } from '../src/theme/store';
import { ThemeStatusBar } from '../src/theme/ThemeStatusBar';
import { createSshFixture } from './sshFixture';

setInterfaceLanguage('zh');
function createClient(mode: string, host = 'phone'): GuiToolsClient['terminal'] {
  const sessions = new Map<string, { info: TerminalInfo; events: TerminalEvent[] }>();
  const ssh = createSshFixture('Discovery', info => sessions.set(info.id, { info,
    events: [{ type: 'output', data: [...new TextEncoder().encode(`SSH ready · ${host}\r\n$ `)] }] }));
  const list = ssh.profiles.list;
  const save = ssh.profiles.save;
  const files = ssh.files;
  let rejectFirstList = true;
  ssh.files = async (id, action) => {
    if (rejectFirstList && action.type === 'list') {
      rejectFirstList = false;
      throw new Error('client.ssh.fileFailed');
    }
    return files(id, action);
  };
  let rejected = false;
  ssh.profiles.save = async (profile, credentials) => {
    if (profile.name === 'Dev01' && !rejected) {
      rejected = true; throw new Error('client.ssh.storageFailed');
    }
    return save(profile, credentials);
  };
  ssh.profiles.list = async () => {
    if (mode === 'error') throw new Error('client.ssh.loadFailed');
    if (mode === 'empty') return [];
    const profiles = await list();
    if (host !== 'laptop') return profiles;
    return [...profiles, ...Array.from({ length: 14 }, (_, i) => ({
      ...profiles[0], id: 'backup-' + i, name: '备份服务器 ' + (i + 1),
    }))];
  };
  return {
    ssh, list: async () => [...sessions.values()].map(value => value.info),
    open: async () => { throw new Error('Discovery must not open a local shell'); },
    link: async () => { throw new Error('Not used by this fixture'); },
    read: async (id, cursor) => ({ found: sessions.has(id), cursor: sessions.get(id)?.events.length ?? 0,
      truncated: false, events: sessions.get(id)?.events.slice(cursor) ?? [] }),
    write: async (id, data) => {
      sessions.get(id)?.events.push({ type: 'output', data: [...new TextEncoder().encode(data)] });
    },
    resize: async () => {}, close: async id => { sessions.delete(id); },
    writeBinary: async () => {}, binaryMode: async () => {},
  };
}

function useFixtureDirectory(mode: string) {
  const hosts = useSshHostRegistry<MobileSshHost>(mode);
  const { requestedId, report } = hosts;
  const [expanded, setExpanded] = useState(false);
  const devices = [
    { deviceId: 'offline', name: '离线电脑', platform: 'Linux', online: false },
    { deviceId: 'computer', name: '我的工作电脑', platform: 'Windows', online: true },
    { deviceId: 'laptop', name: '另一台电脑', platform: 'macOS', online: true },
    ...Array.from({ length: expanded ? 20 : 0 }, (_, i) => ({ deviceId: 'test-' + i,
      name: '测试电脑 ' + (i + 1), platform: 'Linux', online: true })),
  ];
  useEffect(() => {
    if (!requestedId) return;
    const timer = setTimeout(() => report(requestedId, { client: createClient(mode, requestedId), ready: true }),
      requestedId === 'computer' ? 1800 : 100);
    return () => clearTimeout(timer);
  }, [mode, requestedId, report]);
  return { ...hosts, devices, refresh: { loading: false, refresh: () => setExpanded(value => !value) } };
}

function DiscoverySshFixture() {
  const [fonts] = useFonts(Ionicons.font);
  const [page, setPage] = useState('discover');
  const [mode, setMode] = useState('saved');
  const client = useMemo(() => createClient(mode), [mode]);
  const directory = useFixtureDirectory(mode);
  const [controls, setControls] = useState(true);
  useEffect(() => {
    void Linking.getInitialURL().then(url => {
      if (!url?.startsWith('sshfixture:')) return;
      setControls(false);
      updateThemeMode(url.endsWith('dark') ? 'dark' : 'light');
    });
  }, []);
  const color = useThemeColor();
  const canvas = { flex: 1, backgroundColor: color('#ededed', 'canvas') };
  return <SafeAreaProvider><NativeBrowserProvider scope="DiscoverySshFixture"><SafeAreaView style={canvas} edges={['left', 'right', 'bottom']}>
    <ThemeStatusBar />
    {controls && <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingTop: 30 }}>
      <Button title="Light" onPress={() => updateThemeMode('light')} />
      <Button title="Dark" onPress={() => updateThemeMode('dark')} />
      <Button title="Saved" onPress={() => setMode('saved')} />
      <Button title="Empty" onPress={() => setMode('empty')} />
      <Button title="Error" onPress={() => setMode('error')} />
    </View>}
    {fonts && <PrimaryPagePager page={page} onChange={setPage}
      pageStyles={{ chat: canvas, accounts: canvas, discover: canvas, settings: canvas }} pages={{
        chat: null,
        discover: <DiscoveryPage onOpen={setPage} />, accounts: null, settings: null,
      }}>{page === 'ssh' && <SshPage key={mode} client={client} directory={directory}
        onBack={() => setPage('discover')} />}
      </PrimaryPagePager>}
    <BottomNavigation activePage={page} onChange={setPage} />
  </SafeAreaView></NativeBrowserProvider></SafeAreaProvider>;
}
registerRootComponent(DiscoverySshFixture);
