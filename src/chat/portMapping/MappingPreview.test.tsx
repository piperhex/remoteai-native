import * as React from 'react';
import type { WebViewMessageEvent, WebViewProps } from 'react-native-webview';
import { beforeEach, expect, it, vi } from 'vitest';
import { MappingPreview } from './MappingPreview';
import type { MappingBrowserToolbar } from './MappingBrowserToolbar';
import type { MappingBrowserSettings } from './MappingBrowserSettings';
import type { BrowserDownloadRequest } from '../../downloads/browserDownload';
import { mappingBrowserUrl, useMappingBrowser } from './useMappingBrowser';
import type { NativeBrowserResource } from '../../browser/browserTabs';
import { PREVIEW_NETWORK_BUSY, PREVIEW_NETWORK_IDLE } from './previewNetworkActivity';

vi.mock('../../browser/useLivePageReference', () => ({ useLivePageReference: () => ({ receive: () => false }) }));
vi.mock('../../browser/BrowserTabMenu', async original => ({
  ...await original<typeof import('../../browser/BrowserTabMenu')>(), BrowserTabMenu: 'TabMenu',
}));

const runtime = vi.hoisted(() => ({ platform: 'android', cursor: 0, states: [] as unknown[],
  refs: [] as { current: unknown }[], refCursor: 0,
  openURL: vi.fn(async (_url: string) => {}),
  webview: { reload: vi.fn(), goBack: vi.fn(), goForward: vi.fn(), injectJavaScript: vi.fn() } }));
vi.mock('react', async original => ({ ...await original<typeof React>(),
  useEffect: vi.fn(), useLayoutEffect: vi.fn(),
  useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
  useRef: (initial: unknown) => {
    const index = runtime.refCursor++;
    return runtime.refs[index] ??= { current: initial === null ? runtime.webview : initial };
  },
  useState: (initial: unknown) => {
    const index = runtime.cursor++;
    if (!(index in runtime.states)) runtime.states[index] = initial;
    return [runtime.states[index], (value: unknown) => {
      runtime.states[index] = typeof value === 'function' ? value(runtime.states[index]) : value;
    }];
  },
}));
vi.mock('react-native', () => ({ Linking: { openURL: runtime.openURL }, Keyboard: { dismiss: vi.fn() },
  StyleSheet: { absoluteFill: {} }, NativeModules: {},
  useWindowDimensions: () => ({ width: 393, height: 852, scale: 1, fontScale: 1 }),
  Modal: 'Modal', Platform: { get OS() { return runtime.platform; } },
  Pressable: 'Pressable', TextInput: 'TextInput', Text: 'Text', View: 'View' }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon', MaterialCommunityIcons: 'Icon' }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: 'Provider', SafeAreaView: 'SafeAreaView' }));
vi.mock('react-native-webview', () => ({ WebView: 'WebView' }));
vi.mock('expo-sqlite/kv-store', () => ({ default: { getItemSync: vi.fn(), setItemSync: vi.fn() } }));
vi.mock('../../../vendor/shared/port-mapping/deviceRegistry', () => ({ useDeviceMappings: () => [] }));
vi.mock('../../browser/MappingCertificateWarning', () => ({ MappingCertificateWarning: 'CertificateWarning' }));
vi.mock('../../browser/BrowserLoadError', () => ({ BrowserLoadError: 'BrowserLoadError' }));
vi.mock('react-native-view-shot', () => ({ captureRef: vi.fn() }));
vi.mock('../../browser/useBrowserNavigationGestures', () => ({ useBrowserNavigationGestures: () => ({}) }));
vi.mock('../../browser/context', () => ({ useBrowserSafeAreaEdges: () => undefined }));
vi.mock('../../browser/BrowserFullscreenExit', () => ({ BrowserFullscreenExit: 'FullscreenExit' }));
vi.mock('../../browser/inspector/useBrowserInspector', () => ({
  browserInspectorAvailable: true,
}));
vi.mock('./MappingPreviewActivity', () => ({ MappingPreviewActivity: 'Activity' }));
vi.mock('./useBrowserPhotoAnnotation', () => ({ useBrowserPhotoAnnotation: () => ({ enabled: false, editor: null }) }));
vi.mock('./MappingBrowserToolbar', () => ({ MappingBrowserToolbar: 'Toolbar' }));
vi.mock('./MappingBrowserSettings', () => ({ MappingBrowserSettings: 'Settings' }));
vi.mock('../../browser/BrowserBookmarks', () => ({ BrowserBookmarks: 'Bookmarks' }));
vi.mock('../../browser/BrowserHome', () => ({ BrowserHome: 'Home' }));
vi.mock('../../browser/BrowserMousePanel', () => ({
  BrowserMousePanel: 'MousePanel', useBrowserMousePreference: () => React.useState(false),
}));
vi.mock('../../browser/BrowserPortMappings', () => ({ BrowserPortMappings: 'Mappings' }));
vi.mock('../../browser/BrowserSearchEngines', () => ({ BrowserSearchEngines: 'SearchEngines' }));
vi.mock('../../browser/BrowserAgentPicker', () => ({ BrowserAgentPicker: 'AgentPicker' }));
vi.mock('../../browser/BrowserAgentContext', () => ({ useBrowserAgents: () => ({
  selected: 'test', network: { ready: true, failed: false }, profiles: [{ id: 'test', mobile: 'Mobile/1', desktop: 'Desktop/1' }],
}) }));
vi.mock('../../browser/BrowserHistory', () => ({ BrowserHistory: 'History' }));
vi.mock('../../browser/BrowserPasswords', () => ({ BrowserPasswords: 'Passwords', NativePasswordCapture: 'Capture' }));
vi.mock('../../browser/PasswordSuggestions', () => ({ NativePasswordSuggestions: 'Suggestions' }));
vi.mock('../../browser/useBrowserRecords', () => ({ useNativeBrowserRecords: () => ({
  navigate: vi.fn(), receive: () => false, script: '', controls: {}, fill: vi.fn(), closeCapture: vi.fn(),
}) }));
vi.mock('../../browser/searchEngine', () => ({ useNativeSearchEngine: () => ({ engine: 'google' }) }));
vi.mock('./mappingBrowserStyles', () => ({ useMappingBrowserStyles: () => ({}) }));
vi.mock('../../components/Modal', () => ({ Modal: 'Modal' }));
vi.mock('../styles', () => ({ useStyles: () => ({}) }));
vi.mock('../../i18n', async () => ({ ...await vi.importActual<typeof import('../../i18n')>('../../i18n'),  }));

type Props = WebViewProps & Partial<React.ComponentProps<typeof MappingBrowserToolbar>>
  & { children?: React.ReactNode; active?: boolean; onPress?: () => void };
function elements(node: React.ReactNode): React.ReactElement<Props>[] {
  return React.Children.toArray(node).flatMap(child => React.isValidElement<Props>(child)
    ? [child, ...elements(child.props.children)] : []);
}
function render(onDownload?: (request: BrowserDownloadRequest) => void) {
  runtime.cursor = 0;
  runtime.refCursor = 0;
  return elements(MappingPreview({ port: 3002, close: vi.fn(), onDownload }));
}
const webview = () => render().find(node => node.type === 'WebView')!.props;
const browser = () => render().find(node => node.type === 'Toolbar')!.props.browser!;
const active = () => browser().activity.active;
const message = (data: string) => webview().onMessage!({ nativeEvent: { data } } as WebViewMessageEvent);

beforeEach(() => {
  vi.stubGlobal('React', React); vi.clearAllMocks(); runtime.states = []; runtime.refs = []; runtime.platform = 'android';
});

it.each(['ios', 'android'])('passes both halves of the selected pair to the %s WebView before navigation', platform => {
  runtime.platform = platform;
  expect(webview().userAgent).toBe('Mobile/1');
  runtime.cursor = 0; runtime.refCursor = 0;
  const page = elements(MappingPreview({ initialUrl: 'https://example.test', desktop: true, close: vi.fn() }));
  expect(page.find(node => node.type === 'WebView')?.props.userAgent).toBe('Desktop/1');
});

it.each([{ platform: 'ios', compact: false }, { platform: 'ios', compact: true },
  { platform: 'android', compact: false }, { platform: 'android', compact: true }])(
  'opens private menus from the existing $platform toolbar (compact=$compact)', async ({ platform, compact }) => {
  runtime.platform = platform;
  const { MappingBrowserToolbar: toolbar } = await vi.importActual<typeof import('./MappingBrowserToolbar')>(
    './MappingBrowserToolbar');
  const props = render().find(node => node.type === 'Toolbar')!.props as React.ComponentProps<typeof toolbar>;
  const ordinary = toolbar({ ...props, compact, incognito: false });
  const openModeMenu = vi.fn(), newTab = vi.fn();
  const privateTab = toolbar({ ...props, compact, incognito: true, openModeMenu, newTab });
  expect(privateTab.props.style).toEqual(ordinary.props.style);
  const frame = elements(privateTab).find(node => React.Children.toArray(node.props.children)
    .some(child => React.isValidElement(child) && child.type === 'TextInput'));
  const badge = elements(frame?.props.children).find(node => node.props.accessibilityRole === 'button');
  expect(badge).toBeDefined();
  badge!.props.onPress!();
  const plus = elements(privateTab).find(node => node.type === 'Pressable'
    && node.props.accessibilityState?.expanded === false && node.props.accessibilityLabel !== badge!.props.accessibilityLabel);
  plus!.props.onPress!();
  expect(openModeMenu.mock.calls.map(([kind]) => kind)).toEqual(['exit', 'new']);
  expect(newTab).not.toHaveBeenCalled();
  expect(elements(ordinary).some(node => node.props.accessibilityLabel === badge!.props.accessibilityLabel)).toBe(false);
});

it.each(['ios', 'android'])('dispatches only the selected private menu action on %s', async platform => {
  runtime.platform = platform;
  const exitIncognito = vi.fn(), newTab = vi.fn(), newIncognitoTab = vi.fn();
  const page = () => {
    runtime.cursor = 0; runtime.refCursor = 0;
    return elements(MappingPreview({ incognito: true, close: vi.fn(), exitIncognito, newTab, newIncognitoTab }));
  };
  const actions = (kind: 'new' | 'exit') => {
    page().find(node => node.type === 'Toolbar')!.props.openModeMenu!(kind, null);
    return (page().find(node => node.type === 'TabMenu')!.props as { actions: { run: () => void }[] }).actions;
  };
  const choices = actions('new');
  expect(choices).toHaveLength(2);
  choices[0].run(); choices[1].run();
  expect(newTab).toHaveBeenCalledTimes(1); expect(newIncognitoTab).toHaveBeenCalledTimes(1);
  expect(exitIncognito).not.toHaveBeenCalled();
  const exit = actions('exit');
  expect(exit).toHaveLength(1);
  exit[0].run(); expect(exitIncognito).toHaveBeenCalledTimes(1);
});

it('opens the mouse from settings and removes it when switched off', () => {
  const panel = () => {
    const node = render().find(node => node.type === 'MousePanel')!;
    const { enabled, active } = node.props as { enabled: boolean; active: boolean };
    return enabled && active;
  };
  const settings = () => {
    render().find(node => node.type === 'Toolbar')!.props.openSettings!();
    return render().find(node => node.type === 'Settings')!.props as React.ComponentProps<typeof MappingBrowserSettings>;
  };
  expect(panel()).toBe(false);
  const off = settings(); expect(off.mouseEnabled).toBe(false); off.toggleMouse();
  expect(panel()).toBe(true);
  const on = settings(); expect(on.mouseEnabled).toBe(true); expect(panel()).toBe(false);
  on.toggleMouse(); expect(panel()).toBe(false);
});

it('keeps the browser home free of a WebView until an address is requested', () => {
  const home = () => {
    runtime.cursor = 0; runtime.refCursor = 0;
    return elements(MappingPreview({ close: vi.fn() }));
  };
  expect(home().some(node => node.type === 'WebView')).toBe(false);
  home().find(node => node.type === 'Toolbar')!.props.browser!.visit('https://example.test/');
  expect(home().find(node => node.type === 'WebView')!.props.source).toMatchObject({ uri: 'https://example.test/' });
});

it('enables website location and prompts before capture', () => {
  expect(webview()).toMatchObject({ mediaCapturePermissionGrantType: 'prompt', geolocationEnabled: true,
    allowsInlineMediaPlayback: true });
});

it('forwards files from the native browser listener and clears navigation progress', () => {
  const download = vi.fn();
  const page = render(download).find(node => node.type === 'WebView')!.props;
  const request = { downloadUrl: 'https://example.test/export', downloadName: 'report.zip', mimeType: 'application/zip' };
  page.onFileDownload!({ nativeEvent: request } as never);
  expect(download).toHaveBeenCalledExactlyOnceWith(request);
  expect(active()).toBe(false);
});

it('reads private attachments in the originating WebView', () => {
  const download = vi.fn(), pageDownloads = { begin: vi.fn(), finished: vi.fn(), failed: vi.fn() };
  const props = elements(MappingPreview({ port: 3002, close: vi.fn(), incognito: true, onDownload: download,
    pageDownloads })).find(node => node.type === 'WebView')!.props;
  props.onFileDownload!({ nativeEvent: { downloadUrl: 'https://example.test/file', downloadName: 'file' } } as never);
  const args = JSON.stringify(['https://example.test/file', 'file', true]);
  expect(runtime.webview.injectJavaScript).toHaveBeenCalledWith(expect.stringContaining(args));
  expect(download).not.toHaveBeenCalled();
});

it('shows activity from initial navigation through outstanding page requests', () => {
  expect(active()).toBe(true);
  message(PREVIEW_NETWORK_BUSY);
  webview().onLoadEnd!({} as never);
  expect(active()).toBe(true);
  message(PREVIEW_NETWORK_IDLE);
  expect(active()).toBe(false);
  message('unrelated page message');
  expect(active()).toBe(false);
  message(PREVIEW_NETWORK_BUSY);
  expect(active()).toBe(true);
  message(PREVIEW_NETWORK_IDLE);
  expect(active()).toBe(false);
});

it('does not stop page loading when an individual request finishes', () => {
  message(PREVIEW_NETWORK_BUSY);
  message(PREVIEW_NETWORK_IDLE);
  expect(active()).toBe(true);
  webview().onLoadEnd!({} as never);
  expect(active()).toBe(false);
});

it('uses document progress for the line and keeps it hidden during later background requests', () => {
  const progress = () => browser().activity.progress;
  const report = (value: number) => webview().onLoadProgress!({ nativeEvent: { progress: value } } as never);
  report(0.6); report(0.3);
  expect(progress()).toBe(0.6);
  webview().onLoadEnd!({} as never);
  report(1); message(PREVIEW_NETWORK_BUSY);
  expect(progress()).toBeNull();
  browser().navigate('reload');
  expect(progress()).toBe(0);
  report(0.2);
  expect(progress()).toBe(0.2);
  webview().onError!({} as never);
  expect(progress()).toBeNull();
});

it('clears activity on failure and starts it immediately for refresh and back navigation', () => {
  message(PREVIEW_NETWORK_BUSY);
  webview().onError!({} as never);
  expect(active()).toBe(false);
  browser().navigate('reload');
  expect(runtime.webview.reload).toHaveBeenCalledOnce();
  expect(active()).toBe(true);
  webview().onLoadEnd!({} as never);
  expect(active()).toBe(false);
  webview().onNavigationStateChange!({ canGoBack: true } as never);
  browser().navigate('goBack');
  expect(runtime.webview.goBack).toHaveBeenCalledOnce();
  expect(active()).toBe(true);
});

it('tracks navigation history and opens the current page externally without reloading the initial source', async () => {
  webview().onNavigationStateChange!({ url: 'http://127.0.0.1:3002/next',
    canGoBack: true, canGoForward: false } as never);
  expect(browser().address).toBe('http://127.0.0.1:3002/next');
  expect(browser().history).toEqual({ back: true, forward: false });
  expect(webview().source).toEqual({ uri: 'http://127.0.0.1:3002' });
  browser().setAddress('http://not-submitted.example');
  await browser().openExternal();
  expect(runtime.openURL).toHaveBeenCalledWith('http://127.0.0.1:3002/next');
  webview().onNavigationStateChange!({ url: 'http://127.0.0.1:3002',
    canGoBack: false, canGoForward: true } as never);
  expect(browser().history).toEqual({ back: true, forward: true });
  browser().navigate('goForward');
  expect(runtime.webview.goForward).toHaveBeenCalledOnce();
});

it('submits HTTP addresses and preserves invalid input without navigating', () => {
  browser().setAddress('127.0.0.1:3002/next'); browser().submit();
  expect(webview().source).toEqual({ uri: 'http://127.0.0.1:3002/next' });
  browser().setAddress('javascript:alert(1)'); browser().submit();
  expect(browser().error).toBe('请使用有效的服务器地址。');
  expect(browser().address).toBe('javascript:alert(1)');
  expect(webview().source).toEqual({ uri: 'http://127.0.0.1:3002/next' });
  for (const value of ['', 'file:///private', 'data:text/html,hello', 'https://']) {
    expect(mappingBrowserUrl(value)).toBeUndefined();
  }
  expect(mappingBrowserUrl(' https://example.com/a?q=1 ')).toBe('https://example.com/a?q=1');
  expect(mappingBrowserUrl('localhost:8080')).toBe('http://localhost:8080/');
});

it('never loads a bare file URL passed in as a website or received from a page', () => {
  const file = 'file:///storage/emulated/0/Downloads/invoice.pdf';
  const current = () => {
    runtime.cursor = 0; runtime.refCursor = 0;
    return useMappingBrowser(file);
  };
  expect(current().homeVisible).toBe(true);
  expect(current().source.uri).toBe('');
  current().visit('/storage/emulated/0/Downloads/invoice.pdf');
  current().onNavigationStateChange({ url: file, title: 'invoice.pdf' } as never);
  expect(current().currentUrl).toBe('');
  expect(current().address).toBe('');
});

it('keeps pasted local paths out of the WebView, history requests and searches', () => {
  const page = 'https://example.test/';
  let resource: NativeBrowserResource | undefined;
  const current = () => {
    runtime.cursor = 0; runtime.refCursor = 0;
    return useMappingBrowser(page, resource, {
      create: file => ({ url: file.url.href, title: file.name, render: () => null }),
      select: next => { resource = next; },
    });
  };
  const path = '"C:\\My Files\\滴滴电子发票.pdf"';
  const url = 'file:///C:/My%20Files/' + encodeURIComponent('滴滴电子发票.pdf');
  current().visit(path);
  expect(current().currentUrl).toBe(page);
  current().submit(path);
  expect(current().currentUrl).toBe(url);
  expect(current().address).toBe(url);
  expect(current().title).toBe('滴滴电子发票.pdf');
  expect(current().source.uri).toBe(page);
  current().navigate('reload');
  expect(current().resourceGeneration).toBe(1);
  const first = resource;
  current().submit('/storage/emulated/0/Download/test.pdf');
  expect(current().title).toBe('test.pdf');
  current().navigate('goBack');
  expect(resource).toBe(first);
  expect(current().history.forward).toBe(true);
  current().navigate('goForward');
  expect(current().title).toBe('test.pdf');
  current().navigate('goBack');
  current().navigate('goBack');
  expect(current().currentUrl).toBe(page);
  expect(current().history.forward).toBe(true);
  current().navigate('goForward');
  expect(current().currentUrl).toBe(url);
  expect(current().webUrl).toBe(page);
  current().submit('\\\\server\\My Files\\test.pdf');
  expect(current().error).toContain('文件路径');
  expect(current().source.uri).toBe(page);
  expect(runtime.webview.injectJavaScript).not.toHaveBeenCalled();
});

it('does not discard a presentation when a pasted path is canceled', () => {
  const open = vi.fn();
  const resource = { url: 'file:///deck.pptx', title: 'deck.pptx', render: () => null, beforeDiscard: vi.fn() };
  const current = () => {
    runtime.cursor = 0; runtime.refCursor = 0;
    return useMappingBrowser(resource.url, resource, { create: open.mockReturnValue(resource), select: vi.fn() });
  };
  current().submit('/storage/emulated/0/Download/test.pdf');
  expect(current().currentUrl).toBe(resource.url);
  expect(open).not.toHaveBeenCalled();
  resource.beforeDiscard.mock.calls[0][0]();
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ name: 'test.pdf' }));
});

it('submits the native input value before a pending React render', () => {
  const current = browser();
  current.setAddress('http://127.0.0.1:3003/');
  current.submit('http://127.0.0.1:3003/');
  expect(webview().source).toEqual({ uri: 'http://127.0.0.1:3003/' });
});

it('reloads the current address and reports external browser errors without closing the preview', async () => {
  browser().submit();
  expect(runtime.webview.reload).toHaveBeenCalledOnce();
  runtime.openURL.mockRejectedValueOnce(new Error('not available'));
  await browser().openExternal();
  expect(browser().error).toBe('无法打开浏览器，请重试。');
});

it('can revisit a submitted address after going back without losing browser history', () => {
  browser().setAddress('http://127.0.0.1:3002/next'); browser().submit();
  webview().onNavigationStateChange!({ url: 'http://127.0.0.1:3002/next',
    canGoBack: true, canGoForward: false } as never);
  browser().navigate('goBack');
  webview().onNavigationStateChange!({ url: 'http://127.0.0.1:3002/',
    canGoBack: false, canGoForward: true } as never);
  expect(webview().source).toEqual({ uri: 'http://127.0.0.1:3002/next' });
  browser().setAddress('http://127.0.0.1:3002/next'); browser().submit();
  expect(webview().source).toEqual({ uri: 'http://127.0.0.1:3002/next' });
  expect(runtime.webview.injectJavaScript).toHaveBeenCalledWith(
    'window.location.assign("http://127.0.0.1:3002/next"); true;');
});

it('searches numbers and never turns delayed navigation or error reports into new loads', () => {
  browser().submit('666');
  const source = webview().source;
  expect(source).toEqual({ uri: 'https://www.google.com/search?q=666' });
  browser().submit('664656');
  const pending = webview().source;
  expect(pending).toEqual({ uri: 'https://www.google.com/search?q=664656' });
  for (const url of ['http://0.0.2.154/', 'http://0.10.36.80/', 'http://0.0.2.154/']) {
    webview().onNavigationStateChange!({ url, canGoBack: true, canGoForward: false } as never);
    webview().onError!({} as never);
    expect(webview().source).toBe(pending);
  }
  expect(runtime.webview.injectJavaScript).not.toHaveBeenCalled();
  expect(runtime.webview.reload).not.toHaveBeenCalled();
});

it('revisits the last submitted URL from a bookmark after a redirect', () => {
  const target = 'https://example.test/start?q=%22quoted%22';
  browser().visit(target);
  webview().onNavigationStateChange!({ url: 'https://example.test/final',
    canGoBack: true, canGoForward: false } as never);
  browser().visit(target);
  expect(runtime.webview.injectJavaScript).toHaveBeenCalledWith(`window.location.assign(${JSON.stringify(target)}); true;`);
  expect(runtime.webview.reload).not.toHaveBeenCalled();
});

it('resets requests from the previous document when navigating to another page', () => {
  message(PREVIEW_NETWORK_BUSY);
  webview().onLoadStart!({} as never);
  webview().onLoadEnd!({} as never);
  expect(active()).toBe(false);
  expect(webview().injectedJavaScriptBeforeContentLoaded).toBe(webview().injectedJavaScript);
});

it('retains the resource when browsing websites and reloads the selected website after returning', () => {
  const resource = { url: 'file:///report.md', title: 'report.md', render: () => null };
  const current = () => {
    runtime.cursor = 0; runtime.refCursor = 0;
    return useMappingBrowser(resource.url, resource);
  };
  expect(current().resourceVisible).toBe(true);
  current().submit('https://example.test/');
  current().onNavigationStateChange({ url: 'https://example.test/',
    canGoBack: false, canGoForward: false, title: 'Example' } as never);
  current().navigate('goBack');
  expect(current().currentUrl).toBe(resource.url);
  expect(current().history).toEqual({ back: true, forward: true });
  current().submit('https://example.test/');
  expect(current().resourceVisible).toBe(false);
  expect(runtime.webview.reload).toHaveBeenCalledOnce();
  expect(current().resourceGeneration).toBe(0);
  current().navigate('goBack');
  current().navigate('reload');
  expect(current().resourceGeneration).toBe(1);
  current().navigate('goForward');
  expect(current().currentUrl).toBe('https://example.test/');
});

it('keeps an edited presentation mounted until a reload is explicitly approved', () => {
  let approve!: () => void;
  const resource = { url: 'file:///deck.pptx', title: 'deck.pptx', render: () => null,
    beforeDiscard: (proceed: () => void) => { approve = proceed; } };
  const current = () => {
    runtime.cursor = 0; runtime.refCursor = 0;
    return useMappingBrowser(resource.url, resource);
  };
  current().navigate('reload');
  expect(current().resourceGeneration).toBe(0);
  approve();
  expect(current().resourceGeneration).toBe(1);
});

it('returns home without replacing a resource and restores it with Back', () => {
  const resource = { url: 'file:///report.md', title: 'report.md', render: () => null };
  const current = () => {
    runtime.cursor = 0; runtime.refCursor = 0;
    return useMappingBrowser(resource.url, resource);
  };
  current().home();
  expect(current().homeVisible).toBe(true);
  expect(current().currentUrl).toBe('');
  expect(current().address).toBe('');
  current().navigate('goBack');
  expect(current().homeVisible).toBe(false);
  expect(current().resourceVisible).toBe(true);
  expect(current().currentUrl).toBe(resource.url);
  current().navigate('goBack');
  expect(current().homeVisible).toBe(true);
  expect(current().history).toEqual({ back: false, forward: true });
  current().navigate('goForward');
  expect(current().resourceVisible).toBe(true);
  expect(current().homeVisible).toBe(false);
  expect(current().resourceGeneration).toBe(0);
});

it('keeps background URL updates out of the home address bar and opens a homepage link', () => {
  browser().home();
  webview().onNavigationStateChange!({ url: 'http://127.0.0.1:3002/',
    canGoBack: false, canGoForward: false } as never);
  expect(browser().address).toBe('');
  browser().visit('http://127.0.0.1:3002/');
  expect(browser().homeVisible).toBe(false);
  expect(browser().address).toBe('http://127.0.0.1:3002/');
  expect(runtime.webview.reload).not.toHaveBeenCalled();
});
