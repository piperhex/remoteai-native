import React, { Children, isValidElement, useEffect, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WebViewProps } from 'react-native-webview';
import type { ProjectBrowserClient } from '../../vendor/shared/project-browser/protocol';
import { ProjectBrowser } from './ProjectBrowser';
import { readBrowserSession } from './projectBrowserSessions';

const runtime = vi.hoisted(() => ({
  cursor: 0, state: [] as unknown[], refs: [] as { current: unknown }[], refCursor: 0,
  inject: vi.fn(), fontScale: 1, claim: vi.fn(() => true),
  pending: undefined as { cwd: string; path: string } | undefined,
}));
vi.mock('react', async original => ({ ...await original<typeof React>(),
  useEffect: vi.fn(), useMemo: <T,>(create: () => T) => create(),
  useContext: () => ({ request: runtime.pending, claim: runtime.claim }),
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
  useState: (initial: unknown) => {
    const slot = runtime.cursor++;
    if (!(slot in runtime.state)) runtime.state[slot] = initial;
    return [runtime.state[slot], (value: unknown) => {
      runtime.state[slot] = typeof value === 'function' ? value(runtime.state[slot]) : value;
    }];
  },
  useRef: (initial: unknown) => {
    const slot = runtime.refCursor++;
    runtime.refs[slot] ??= { current: slot === 0 ? { injectJavaScript: runtime.inject } : initial };
    return runtime.refs[slot];
  },
}));
vi.mock('react-native', () => ({ ActivityIndicator: 'Spinner', KeyboardAvoidingView: 'View',
  useWindowDimensions: () => ({ fontScale: runtime.fontScale }),
  Modal: 'Modal', Platform: { OS: 'android' }, Pressable: 'Button', Text: 'Text', View: 'View' }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: 'View', SafeAreaView: 'View' }));
vi.mock('react-native-webview', () => ({ WebView: 'WebView' }));
vi.mock('./ProjectBrowserWindow', () => ({ ProjectBrowserWindow: 'Window' }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
vi.mock('expo-asset', () => ({ Asset: {} }));
vi.mock('expo-file-system', () => ({ readAsStringAsync: vi.fn() }));
vi.mock('../i18n', () => ({ t: (key: string) => key, displayText: (key: string) => key,
  displayError: (key: string) => key, useLanguage: () => 'en' }));
vi.mock('../theme/store', () => ({ useThemeColor: () => (value: string) => value, useThemeMode: () => 'light' }));
vi.mock('../theme/styles', () => ({ createThemedStyles: () => () => ({}) }));
vi.mock('../theme/text', () => ({ textMetrics: () => ({}) }));
vi.mock('../theme/useWebviewSource', () => ({ useWebviewSource: (html: string) => ({ html }) }));
vi.mock('../settings/filePreferences', () => ({ useFilePreferences: () => ({ ready: true, delay: 1000 }),
  setFileAutoSave: vi.fn() }));
vi.mock('./projectBrowserHost', () => ({ projectBrowserHost: () => ({}) }));
vi.mock('../discovery/presentationFiles', () => ({ savePresentationCopy: vi.fn() }));
vi.mock('../../vendor/shared/chat/ChatFileReferences', () => ({
  useChatFileReference: () => vi.fn(), useChatFileSelection: () => vi.fn(),
}));

function descendants(tree: ReactNode): ReactElement<WebViewProps & { children?: ReactNode }>[] {
  return Children.toArray(tree).flatMap(child => isValidElement<WebViewProps & { children?: ReactNode }>(child)
    ? [child, ...descendants(child.props.children)] : []);
}
const elements = (client: ProjectBrowserClient, close = vi.fn(), active = true, onPrepared?: () => void) => {
  runtime.cursor = 0; runtime.refCursor = 0;
  const tree = ProjectBrowser({ client, cwd: '/project', active, connected: true, onClose: close, onHide: vi.fn(),
    onPrepared });
  return descendants(tree);
};
const render = (client: ProjectBrowserClient, close = vi.fn(), active = true) =>
  elements(client, close, active).find(child => child.type === 'WebView')!;
const receive = (view: ReactElement<WebViewProps>, message: object) =>
  view.props.onMessage!({ nativeEvent: { data: JSON.stringify(message) } } as
    Parameters<NonNullable<WebViewProps['onMessage']>>[0]);
const client = (): ProjectBrowserClient => ({ list: vi.fn(), read: vi.fn(), save: vi.fn(), mutate: vi.fn() });

beforeEach(() => {
  vi.stubGlobal('React', React); vi.clearAllMocks();
  runtime.refs = []; runtime.state = ['<html/>', '', 'mounted', false, 0];
  runtime.fontScale = 1;
  runtime.pending = undefined;
});
afterEach(() => vi.unstubAllGlobals());

it('retains the directory connection and pauses autosave while hidden', () => {
  const api = client();
  for (const active of [true, false, true]) {
    receive(render(api, vi.fn(), active), { type: 'ready' });
    expect(runtime.inject).toHaveBeenLastCalledWith(expect.stringContaining('"connected":true'));
    expect(runtime.inject).toHaveBeenLastCalledWith(expect.stringContaining(`"autoSaveDelay":${active ? 1000 : 0}`));
  }
});

function updateEffects(api: ProjectBrowserClient, active: boolean) {
  vi.mocked(useEffect).mockClear();
  const view = render(api, vi.fn(), active);
  for (const [effect, dependencies] of vi.mocked(useEffect).mock.calls) {
    if (dependencies?.length) effect();
  }
  return view;
}

it('forwards a presentation link only to its active project after the WebView is mounted', () => {
  const api = client();
  runtime.pending = { cwd: '/other', path: '/other/deck.pptx' };
  updateEffects(api, true);
  runtime.pending = { cwd: '/project', path: '/project/deck.pptx' };
  updateEffects(api, false);
  runtime.state[2] = 'loading';
  updateEffects(api, true);
  expect(runtime.claim).not.toHaveBeenCalled();
  runtime.state[2] = 'mounted';
  updateEffects(api, true);
  expect(runtime.claim).toHaveBeenCalledWith(runtime.pending);
  expect(runtime.inject).toHaveBeenLastCalledWith(expect.stringContaining(
    '"type":"openPresentation","path":"/project/deck.pptx"'));
});

it('updates the spreadsheet scale without remounting the browser or replacing a draft', () => {
  const api = client();
  const view = render(api);
  receive(view, { type: 'ready' });
  expect(runtime.inject).toHaveBeenLastCalledWith(expect.stringContaining('"fontScale":1'));
  runtime.fontScale = 1.3;
  updateEffects(api, true);
  expect(runtime.inject).toHaveBeenLastCalledWith(expect.stringContaining('"fontScale":1.3'));
  expect(runtime.inject).not.toHaveBeenLastCalledWith(expect.stringContaining('"snapshot"'));
});

it('does not resend checkpoints or unchanged settings when a retained chat rerenders', () => {
  const api = client();
  const view = render(api, vi.fn(), false);
  const snapshot = { tabs: [], activePath: 'x'.repeat(512 * 1024) };
  receive(view, { type: 'snapshot', cwd: '/project', snapshot });
  receive(view, { type: 'ready' });
  expect(runtime.inject).toHaveBeenLastCalledWith(expect.stringContaining(JSON.stringify(snapshot)));
  runtime.inject.mockClear();
  for (let index = 0; index < 60; index++) updateEffects(api, false);
  expect(runtime.inject).not.toHaveBeenCalled();
  updateEffects(api, true);
  expect(runtime.inject).toHaveBeenCalledOnce();
  expect(runtime.inject).toHaveBeenLastCalledWith(expect.stringContaining('"autoSaveDelay":1000'));
  expect(runtime.inject).not.toHaveBeenLastCalledWith(expect.stringContaining('"snapshot"'));
  expect(readBrowserSession(api, '/project')).toEqual(snapshot);
});

it('acknowledges stored checkpoints and ignores callbacks from an older renderer', () => {
  const api = client();
  const view = render(api);
  const snapshot = { tabs: [], activePath: '/project/draft.ts' };
  receive(view, { type: 'snapshot', cwd: '/project', id: 7, snapshot });
  expect(readBrowserSession(api, '/project')).toEqual(snapshot);
  expect(runtime.inject).toHaveBeenLastCalledWith(expect.stringContaining('"snapshotAck","id":7'));
  view.props.onRenderProcessGone!({} as Parameters<NonNullable<WebViewProps['onRenderProcessGone']>>[0]);
  const replacement = render(api);
  runtime.inject.mockClear();
  receive(view, { type: 'snapshot', cwd: '/project', id: 8, snapshot: { tabs: [] } });
  receive(replacement, { type: 'snapshot', cwd: '/other', id: 8, snapshot: { tabs: [] } });
  expect(runtime.inject).not.toHaveBeenCalled();
  expect(readBrowserSession(api, '/project')).toEqual(snapshot);
});

it('keeps one loading indicator until the project content mounts', () => {
  const api = client();
  const view = render(api);
  const loading = () => elements(api).some(child => child.type === 'Spinner');
  view.props.onLoadStart!({} as Parameters<NonNullable<WebViewProps['onLoadStart']>>[0]);
  receive(view, { type: 'ready' });
  expect(loading()).toBe(true);
  receive(view, { type: 'snapshot', cwd: '/project', snapshot: { tabs: [] } });
  expect(loading()).toBe(false);
});

it('waits for the WebView paint acknowledgement before presenting a prepared browser', () => {
  const api = client();
  const prepared = vi.fn();
  const update = () => {
    vi.mocked(useEffect).mockClear();
    const view = elements(api, vi.fn(), false, prepared).find(child => child.type === 'WebView')!;
    // The fixture already supplies the HTML asset. Run the effects that respond to bridge state changes.
    for (const [effect, dependencies] of vi.mocked(useEffect).mock.calls) {
      if (dependencies?.length) effect();
    }
    return view;
  };
  const view = render(api);
  view.props.onLoadStart!({} as Parameters<NonNullable<WebViewProps['onLoadStart']>>[0]);
  receive(view, { type: 'ready' });
  update();
  expect(runtime.inject).not.toHaveBeenCalledWith(expect.stringContaining('requestAnimationFrame'));
  receive(view, { type: 'snapshot', cwd: '/project', snapshot: { tabs: [] } });
  update();
  expect(runtime.inject).toHaveBeenCalledWith(expect.stringContaining('requestAnimationFrame'));
  expect(prepared).not.toHaveBeenCalled();
  receive(view, { type: 'painted' });
  update();
  expect(prepared).toHaveBeenCalledOnce();
});

it('keeps checkpoints before close and restores them after renderer termination', () => {
  const api = client(); const close = vi.fn(); const view = render(api, close);
  const snapshot = { tabs: [], activePath: '/project/draft.ts' };
  receive(view, { type: 'snapshot', cwd: '/project', snapshot });
  expect(readBrowserSession(api, '/project')).toEqual(snapshot);
  expect(close).not.toHaveBeenCalled();
  view.props.onRenderProcessGone!({} as Parameters<NonNullable<WebViewProps['onRenderProcessGone']>>[0]);
  const recovered = render(api, close);
  expect(recovered.key).not.toBe(view.key);
  receive(recovered, { type: 'ready' });
  expect(runtime.inject).toHaveBeenCalledWith(expect.stringContaining(JSON.stringify(snapshot)));
  receive(view, { type: 'snapshot', cwd: '/project', snapshot: { tabs: [] } });
  receive(recovered, { type: 'snapshot', cwd: '/other', snapshot: { tabs: [] } });
  expect(readBrowserSession(api, '/project')).toEqual(snapshot);
});

it('ignores old request replies after the renderer restarts with new request IDs', async () => {
  const api = client();
  let resolve!: (value: Awaited<ReturnType<ProjectBrowserClient['list']>>) => void;
  vi.mocked(api.list).mockImplementation(() => new Promise(done => { resolve = done; }));
  const view = render(api);
  receive(view, { type: 'request', id: 1, action: 'list', body: { directory: '/project' } });
  view.props.onContentProcessDidTerminate!({} as
    Parameters<NonNullable<WebViewProps['onContentProcessDidTerminate']>>[0]);
  render(api);
  runtime.inject.mockClear();
  resolve({ entries: [], truncated: false, directory: '/project', parent: null });
  await vi.waitFor(() => expect(api.list).toHaveResolved());
  expect(runtime.inject).not.toHaveBeenCalled();
});
