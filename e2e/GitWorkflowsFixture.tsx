import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { useEffect, useMemo, useState } from 'react';
import { AppState, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ChatGit } from '../src/chat/git/ChatGit';
import { ProjectBrowser } from '../src/chat/ProjectBrowser';
import { ProjectBrowserWindowHost } from '../src/chat/ProjectBrowserWindow';
import { ThemeStatusBar } from '../src/theme/ThemeStatusBar';
import { textMetrics } from '../src/theme/text';
import { updateThemeMode, useThemeColor } from '../src/theme/store';
import { workflowFixture } from '../vendor/apps/desktop/e2e/git-workflows-fixture';
import { gitReferenceFiles } from '../vendor/apps/desktop/e2e/git-staging-fixture';
import { mobileDiffSample } from '../vendor/apps/desktop/e2e/git-mobile-diff-fixture';
import { browserRequest } from '../vendor/apps/desktop/e2e/project-browser-fixture';
import { createProjectBrowserClient } from '../vendor/shared/project-browser/protocol';
import { ChatFileReferencesProvider } from '../vendor/shared/chat/ChatFileReferences';
import { createAsyncGitFixture, deletionFixtureFiles } from '../vendor/shared/remote-chat/testing/gitFixture';
import { createGitRepositoriesFixture } from '../vendor/shared/remote-chat/testing/gitRepositoriesFixture';
import { setInterfaceLanguage } from '../vendor/shared/localization/interfaceLanguage';

setInterfaceLanguage('zh');
const cwd = 'C:/project';
const scenarios = [
  ['Git', 'default'], ['Multi', 'multi'], ['Unpublished', 'syncUnpublished'], ['Setup', 'syncNewFolder'],
  ['Conflict', 'timelineConflict'], ['Clean', 'timelineClean'], ['Long list', 'syncMany'],
  ['Delete', 'deletion'], ['Legacy delete', 'legacyDeletion'], ['Diff', 'gitReference'],
  ['Diff list', 'longPicker'], ['Log', 'gitLog'], ['100k', 'largeDiff'],
] as const;
type Scenario = typeof scenarios[number][1];

function Action({ title, run }: { title: string; run: () => void }) {
  const color = useThemeColor();
  return <Pressable accessibilityLabel={title} accessibilityRole="button" onPress={run}
    style={{ paddingHorizontal: 16, minHeight: 48, justifyContent: 'center' }}>
    <Text style={{ ...textMetrics(16, 24), color: color('#138475', 'accent') }}>{title}</Text>
  </Pressable>;
}

function GitWorkflowsFixture() {
  const [scenario, setScenario] = useState<Scenario>();
  const [visible, setVisible] = useState(false);
  const [files, setFiles] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const listener = AppState.addEventListener('change', next => setForeground(next === 'active'));
    return () => listener.remove();
  }, []);
  const { fontScale } = useWindowDimensions();
  const color = useThemeColor();
  const editor = useMemo(() => ({
    ...createProjectBrowserClient(browserRequest),
    timeline: workflowFixture(createAsyncGitFixture(), new Set<string>()).timeline,
  }), []);
  const client = useMemo(() => {
    if (!scenario) return;
    if (scenario === 'legacyDeletion') return createAsyncGitFixture(deletionFixtureFiles());
    if (scenario === 'largeDiff') {
      const sample = mobileDiffSample();
      const host = workflowFixture(createAsyncGitFixture(gitReferenceFiles()), new Set<string>(), sample);
      const staging = host.staging!;
      host.staging = (cwd, request) => {
        if (request.action === 'stage') {
          const part = request.part;
          if (part?.digest !== 'original' || part.lines.length !== 1
            || sample.patch.split('\n')[part.lines[0]] !== '+const last = 22;') {
            throw new Error('Unexpected staged patch offset');
          }
        }
        return staging(cwd, request);
      };
      return host;
    }
    const files = scenario === 'deletion' ? deletionFixtureFiles()
      : scenario === 'gitReference' || scenario === 'longPicker' ? gitReferenceFiles(scenario === 'longPicker')
        : undefined;
    const host = scenario === 'multi' ? createGitRepositoriesFixture(cwd) : createAsyncGitFixture(files);
    const flags = new Set<string>([scenario]);
    if (scenario === 'gitReference') flags.add('gitFolding');
    return workflowFixture(host, flags);
  }, [scenario]);
  return <ChatFileReferencesProvider><SafeAreaProvider><ProjectBrowserWindowHost>
    <ThemeStatusBar />
    <SafeAreaView style={{ flex: 1, padding: 16, backgroundColor: color('#fff', 'canvas') }}>
      <Text style={{ ...textMetrics(16, 24), color: color('#202c29', 'ink') }}>Git · {fontScale.toFixed(1)}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {scenarios.map(([title, scenario]) => <Action key={title} title={title}
          run={() => { setScenario(scenario); setVisible(true); }} />)}
        <Action title="Files" run={() => { setVisible(false); setFiles(true); }} />
      </View>
      <View style={{ flexDirection: 'row' }}>
        <Action title="Light" run={() => updateThemeMode('light')} />
        <Action title="Dark" run={() => updateThemeMode('dark')} />
      </View>
      {client && <ChatGit key={scenario} cwd={cwd} client={client} connected active={visible} foreground={foreground}
        onHide={() => setVisible(false)} onClose={() => { setScenario(undefined); setVisible(false); }} />}
      {files && <ProjectBrowser client={editor} cwd={cwd} connected active onClose={() => setFiles(false)} />}
    </SafeAreaView>
  </ProjectBrowserWindowHost></SafeAreaProvider></ChatFileReferencesProvider>;
}

registerRootComponent(GitWorkflowsFixture);
