import 'react-native-gesture-handler';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { registerRootComponent } from 'expo';
import { useFonts } from 'expo-font';
import { useEffect, useState } from 'react';
import { Linking, PixelRatio, StatusBar, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { NativeBrowserProvider } from '../src/browser/NativeBrowserProvider';
import { ChatFileProvider } from '../src/chat/ChatFilePreview';
import { ChatMarkdown } from '../src/chat/Markdown';
import { ProjectBrowser } from '../src/chat/ProjectBrowser';
import { useStyles } from '../src/chat/styles';
import { BrowserBottomNavigation } from '../src/discovery/BrowserBottomNavigation';
import { DiscoveryPage } from '../src/discovery/DiscoveryPage';
import { FilesPage } from '../src/discovery/FilesPage';
import { NativeAgentProvider } from '../src/discovery/NativeAgent';
import { PresentationLibraryPage } from '../src/discovery/PresentationLibraryPage';
import { PresentationPage } from '../src/discovery/PresentationPage';
import { downloadManager } from '../src/downloads/manager';
import { updateThemeMode, useThemeMode } from '../src/theme/store';
import { PresentationLinks, usePresentationLinks } from '../vendor/shared/chat/projectPresentation';
import { DiscoveryAgentProvider } from '../vendor/shared/chat/discovery/agentContext';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';
import { browserDownloadClient } from './chatBrowserDownloads';
import { cwd, device, files, loadSample, project, projectDirectory, unavailable } from './presentationFiles';

setInterfaceLanguage('zh');
updateThemeMode(PixelRatio.getFontScale() > 1.1 ? 'dark' : 'light');

const scope = 'presentation-fixture';
const session = { baseUrl: 'https://presentation.test', email: 'ppt@presentation.test',
  accessToken: 'fixture', refreshToken: 'fixture' };
const message = '[milestones.pptx](C:/field-review/milestones.pptx)\n\n'
  + '[attachment.pptx](C:/downloads/attachment.pptx)\n\n'
  + '[legacy.ppt](C:/downloads/legacy.ppt)';

function Fixture() {
  const dark = useThemeMode() === 'dark';
  const [fonts] = useFonts({ ...Feather.font, ...Ionicons.font, ...MaterialCommunityIcons.font });
  const [page, setPage] = useState('discover');
  const [editing, setEditing] = useState(false);
  const [browser, setBrowser] = useState(false);
  const [folder, setFolder] = useState(false);
  const [sample, setSample] = useState<Awaited<ReturnType<typeof loadSample>>>();
  const links = usePresentationLinks({
    id: 'files', tabId: 'fixture', cwd, enabled: true, open: () => setFolder(true),
  });
  const styles = useStyles();
  useEffect(() => {
    // Exercise both themes at either device font scale without changing the system appearance.
    void Linking.getInitialURL().then(url => {
      if (url === 'presentation-fixture://dark') updateThemeMode('dark');
      if (url === 'presentation-fixture://light') updateThemeMode('light');
    });
    void loadSample().then(setSample);
    downloadManager.bind({ owner: scope, deviceId: 'fixture-pc', deviceName: 'PC',
      ready: true, mode: 'relay', windowSize: 1, threadId: 'fixture', client: browserDownloadClient, files });
    return () => downloadManager.unbind(files);
  }, []);
  const footer = !editing && <BrowserBottomNavigation activePage={page}
    onChange={next => next === 'settings' ? setFolder(true) : setPage(next)} />;
  return <SafeAreaProvider>{fonts && <PresentationLinks.Provider value={links}>
    <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={dark ? '#161b1a' : '#ffffff'} />
    <NativeBrowserProvider scope={scope} active={browser} onActiveChange={setBrowser} footer={footer}>
      <SafeAreaView style={styles.page} edges={editing ? ['left', 'right', 'bottom'] : ['left', 'right']}>
        {page === 'files' ? <FilesPage device={device} devices={[device]} chooseDevice={() => {}} ready
          client={project} load={projectDirectory} onReferenced={() => setPage('chat')}
          onBack={() => setPage('discover')} /> : page === 'chat' ? <View style={[styles.fill, { padding: 16 }]}>
          <ChatFileProvider ready threadId="fixture" files={files}
            videos={{ ...files, open: unavailable }} load={unavailable}>
            <ChatMarkdown text={message} />
          </ChatFileProvider>
        </View> : page === 'presentations' ?
          <DiscoveryAgentProvider page={page} owner={scope} report={console.warn}>
            <NativeAgentProvider session={session}>
              <PresentationLibraryPage scope={scope} onBack={() => setPage('discover')} onEditingChange={setEditing} />
            </NativeAgentProvider>
          </DiscoveryAgentProvider>
          : page === 'accounts' && sample ?
          <PresentationPage key={page} initial={sample}
            onBack={() => setPage('discover')} onEditingChange={setEditing} /> :
          <DiscoveryPage onOpen={item => {
            if (item === 'presentations' || item === 'files') setPage(item);
          }} />}
        {folder && <ProjectBrowser client={project} cwd={cwd} connected active
          host={{ copyPath: async () => {} }} onClose={() => setFolder(false)} />}
      </SafeAreaView>
    </NativeBrowserProvider>
  </PresentationLinks.Provider>}</SafeAreaProvider>;
}
registerRootComponent(Fixture);
