import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, StyleSheet, Text, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewProps } from 'react-native-webview';
import { useDeviceMappings } from '../../../vendor/shared/port-mapping/deviceRegistry';
import { useLanguage } from '../../i18n';
import { useStyles } from '../styles';
import { useCaptureSelectedTab, type TabAnnotationRequest } from '../../../vendor/shared/browser/useTabAnnotationRequest';
import { useBrowserPhotoAnnotation } from './useBrowserPhotoAnnotation';
import { useMenuSelection, type SelectionReference } from '../../../vendor/shared/browser/references/menuSelection';
import { pageMenuScript } from '../../browser/pageMenuScript';
import { useLivePageReference } from '../../browser/useLivePageReference';
import { BrowserTabMenu, newTabActions } from '../../browser/BrowserTabMenu';
import { marketText } from '../../../vendor/shared/provider-market/i18n';
import { MappingBrowserToolbar } from './MappingBrowserToolbar';
import { MappingBrowserSettings } from './MappingBrowserSettings';
import { useMappingBrowserStyles } from './mappingBrowserStyles';
import { PREVIEW_NETWORK_SCRIPT } from './previewNetworkActivity';
import { useMappingBrowser } from './useMappingBrowser';
import { useMappingCertificate } from '../../browser/useMappingCertificate';
import { MappingCertificateWarning } from '../../browser/MappingCertificateWarning';
import { BrowserLoadError } from '../../browser/BrowserLoadError';
import { mappedHttpRetry } from '../../browser/browserLoadFailure';
import { BrowserBookmarks } from '../../browser/BrowserBookmarks';
import { BrowserHome } from '../../browser/BrowserHome';
import { BrowserMousePanel, useBrowserMousePreference } from '../../browser/BrowserMousePanel';
import { BrowserPortMappings } from '../../browser/BrowserPortMappings';
import type { BrowserDevice } from '../../browser/browserMappings';
import { BrowserSearchEngines } from '../../browser/BrowserSearchEngines';
import { selectionSearch } from '../../../vendor/shared/browser/selectionSearch';
import { BrowserAgentPicker } from '../../browser/BrowserAgentPicker';
import { useBrowserNavigationGestures } from '../../browser/useBrowserNavigationGestures';
import { useBrowserSafeAreaEdges } from '../../browser/context';
import { useBrowserSiteMode } from '../../browser/useBrowserSiteMode';
import { useManagedBrowserPage } from '../../browser/managedBrowserPage';
import type { NativeBrowserResource } from '../../browser/browserTabs';
import type { BrowserFiles } from './useBrowserFiles';
import { BrowserFullscreenExit } from '../../browser/BrowserFullscreenExit';
import { BrowserHistory } from '../../browser/BrowserHistory';
import { BrowserPasswords, NativePasswordCapture } from '../../browser/BrowserPasswords';
import { useNativeBrowserRecords } from '../../browser/useBrowserRecords';
import { NativePasswordSuggestions } from '../../browser/PasswordSuggestions';
import { browserInspectorAvailable, type BrowserInspectorControls } from '../../browser/inspector/useBrowserInspector';
import type { BrowserDownloadRequest } from '../../downloads/browserDownload';
import { PageDownloads, type PageDownloadHandlers } from '../../browser/pageDownloads';
import { isPageDownloadUrl, PAGE_DOWNLOAD_SCRIPT } from '../../browser/pageDownloadScript';

const COMPACT_TOOLBAR_WIDTH = 272;
// The bundled browser helpers use about 34k characters. Android wraps both automatic
// injections in a Java StringBuilder on the UI thread, even for a tab hidden behind chat.
const ANDROID_SCRIPT_LIMIT = 128 * 1024;
type BrowserWebViewProps = { mappingCertificatePolicy?: string; managedBrowserStore?: string };

function browserScript(site: string, records: string, downloads: string) {
  const parts = [pageMenuScript, site, PREVIEW_NETWORK_SCRIPT, records, downloads];
  if (Platform.OS === 'android' && parts.reduce((size, part) => size + part.length, 0) > ANDROID_SCRIPT_LIMIT) {
    return undefined;
  }
  return parts.join('');
}

export function MappingPreview({ port, trustScope, initialUrl = '', resource, files, request, onRequestHandled,
  visible = true, onNavigate, close, returnAtStart, devices = [], incognito = false, newIncognitoTab, exitIncognito, openChildTab,
  tabCount = 1, newTab = () => {}, manageTabs = () => {}, onPreview, desktop = false, onDesktopChange = () => {},
  fullscreen = false, onFullscreenChange = () => {}, suspended = false, inspector, onInspectorObscuredChange,
  onDownload, pageDownloads, openDownloads, onReferenced, annotationRequest, referenceRequest, onSelectionSource }: {
  incognito?: boolean; exitIncognito?: () => void; newIncognitoTab?: () => void; openChildTab?: (url: string) => void;
  port?: number; trustScope?: string; initialUrl?: string; request?: { url: string }; visible?: boolean;
  resource?: NativeBrowserResource; onRequestHandled?: (request: { url: string }) => void;
  files?: BrowserFiles;
  onNavigate?: (url: string, title: string) => void; close: () => void; returnAtStart?: boolean;
  devices?: readonly BrowserDevice[];
  tabCount?: number; newTab?: () => void; manageTabs?: () => void; onPreview?: (uri: string) => void;
  desktop?: boolean; onDesktopChange?: (desktop: boolean) => void;
  fullscreen?: boolean; onFullscreenChange?: (fullscreen: boolean) => void; suspended?: boolean;
  inspector?: BrowserInspectorControls; onInspectorObscuredChange?: (obscured: boolean) => void;
  onDownload?: (request: BrowserDownloadRequest) => void;
  pageDownloads?: PageDownloadHandlers;
  onSelectionSource?: (source?: SelectionReference) => void;
  onReferenced?: () => void; referenceRequest?: TabAnnotationRequest; annotationRequest?: TabAnnotationRequest;
  openDownloads?: () => void;
}) {
  const styles = useStyles();
  const safeAreaEdges = useBrowserSafeAreaEdges();
  const browserStyles = useMappingBrowserStyles();
  const browser = useMappingBrowser(port ? `http://127.0.0.1:${port}` : initialUrl, resource, files);
  const certificate = useMappingCertificate(incognito ? undefined : trustScope, browser.source.uri);
  const mappings = useDeviceMappings();
  const [failure, setFailure] = useState<Parameters<NonNullable<WebViewProps['onError']>>[0]['nativeEvent']>();
  const site = useBrowserSiteMode(desktop, browser.webview, visible && !suspended);
  const managed = useManagedBrowserPage(site.profile, { scope: trustScope, private: incognito,
    certificate: certificate.policy, source: browser.source, currentUrl: browser.webUrl });
  const records = useNativeBrowserRecords(browser.webview, visible && !suspended, managed.temporary);
  const downloads = useRef<PageDownloads | undefined>(undefined);
  downloads.current ??= new PageDownloads();
  const downloadScript = pageDownloads ? PAGE_DOWNLOAD_SCRIPT : '';
  const injectedScript = useMemo(() => browserScript(site.script, records.script, downloadScript),
    [site.script, records.script, downloadScript]);
  const unavailable = site.failed || injectedScript === undefined;
  const { activity } = browser;
  useEffect(() => {
    if (unavailable && activity.active) activity.reset();
  }, [unavailable, activity.active, activity.reset]);
  const [modeMenu, setModeMenu] = useState<{ kind: 'exit' | 'new'; button: View | null }>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fullscreenMenuOpen, setFullscreenMenuOpen] = useState(false);
  const [drawer, setDrawer] = useState<'bookmarks' | 'mappings' | 'search' | 'agents' | 'history' | 'passwords'>();
  const [toolbar, setToolbar] = useState({ height: 0, width: 0 });
  const [previewHeight, setPreviewHeight] = useState(0);
  const page = useRef<View>(null);
  const annotation = useBrowserPhotoAnnotation(page, visible && !suspended ? browser.currentUrl : undefined, onReferenced);
  const [pageMenu, setPageMenu] = useState<{ x: number; y: number }>();
  const labels = marketText(useLanguage());
  const live = useLivePageReference({ url: browser.currentUrl, title: browser.title, page, webview: browser.webview,
    available: !browser.homeVisible && !browser.resourceVisible && !suspended && !unavailable
      && !failure && !!browser.currentUrl,
    referenced: onReferenced });
  const selectionMenu = useMenuSelection();
  const search = openChildTab && selectionSearch(labels, browser.searchEngine, selectionMenu.text, openChildTab);
  useEffect(() => {
    onSelectionSource?.(live.selection);
    return () => onSelectionSource?.();
  }, [live.selection, onSelectionSource]);
  useCaptureSelectedTab(referenceRequest, !!live.reference, () => { void live.reference?.(); });
  const pageReady = browser.homeVisible || browser.resourceVisible || activity.progress === null;
  useCaptureSelectedTab(annotationRequest, pageReady && annotation.enabled, annotation.open);
  const cancelPageMouse = useRef<(() => void) | undefined>(undefined);
  const [mouseEnabled, setMouseEnabled] = useBrowserMousePreference();
  const canInspect = !browser.homeVisible && !browser.resourceVisible && !unavailable;
  const menuVisible = settingsOpen || !!modeMenu;
  const obscured = !!annotation.editor || menuVisible || !!drawer || fullscreenMenuOpen || !!records.candidate || !!records.focus;
  const capturing = useRef(false);
  const snapshotThen = async (action: () => void) => {
    if (capturing.current) return;
    Keyboard.dismiss();
    capturing.current = true;
    try {
      if (page.current && onPreview) {
        const data = await captureRef(page, { format: 'jpg', quality: 0.55, width: 320, result: 'base64' });
        onPreview(`data:image/jpeg;base64,${data}`);
      }
    } catch { /* A page may be detached or protected; the tab still remains available without a thumbnail. */ }
    finally { capturing.current = false; action(); }
  };
  const navigate = (direction: 'back' | 'forward') => {
    if (modeMenu) setModeMenu(undefined);
    else if (fullscreenMenuOpen) setFullscreenMenuOpen(false);
    else if (drawer) setDrawer(undefined);
    else if (settingsOpen) setSettingsOpen(false);
    else if (inspector?.open) inspector.close();
    else if (fullscreen) onFullscreenChange(false);
    else if (direction === 'back' && returnAtStart && browser.atStart) close();
    else if (browser.history[direction]) browser.navigate(direction === 'back' ? 'goBack' : 'goForward');
    else if (direction === 'back') close();
  };
  const gestures = useBrowserNavigationGestures(visible, () => navigate('back'), inspector?.hideKeyboard);
  useEffect(() => () => downloads.current?.reset(), []);
  useEffect(() => {
    if (!suspended) return;
    downloads.current?.reset();
    certificate.dismiss();
    setFailure(undefined);
    browser.resetPage();
  }, [suspended]);
  useEffect(() => {
    if (request) { browser.visit(request.url); onRequestHandled?.(request); }
  }, [request]);
  useEffect(() => {
    if (!request) onNavigate?.(browser.currentUrl, browser.title);
  }, [browser.currentUrl, browser.title]);
  useEffect(() => {
    if (visible) onInspectorObscuredChange?.(obscured);
  }, [visible, obscured, onInspectorObscuredChange]);
  useEffect(() => {
    if (!canInspect && inspector?.open) inspector.close();
  }, [canInspect, inspector?.open, inspector?.close]);
  useEffect(() => {
    if (!visible) {
      setModeMenu(undefined); setPageMenu(undefined); setSettingsOpen(false); setDrawer(undefined);
      // Native keyboard dismissal does not blur focused inputs inside a retained WebView.
      browser.webview.current?.injectJavaScript('document.activeElement?.blur?.(); true;');
    }
  }, [visible]);
  return <SafeAreaView style={styles.page} edges={fullscreen ? ['left', 'right'] : safeAreaEdges} {...gestures}>
    <View style={styles.fill} onLayout={event => setPreviewHeight(event.nativeEvent.layout.height)}>
    {/* Keep the WebView's native parent stable when the menu changes accessibility visibility. */}
    <View collapsable={false} style={styles.fill} accessibilityElementsHidden={menuVisible}
      importantForAccessibility={menuVisible ? 'no-hide-descendants' : 'auto'}>
      {!fullscreen && <MappingBrowserToolbar incognito={incognito} browser={browser} settingsOpen={settingsOpen}
        modeMenu={modeMenu?.kind} openModeMenu={(kind, button) => { Keyboard.dismiss(); setModeMenu({ kind, button }); }}
        compact={toolbar.width > 0 && toolbar.width < COMPACT_TOOLBAR_WIDTH}
        tabCount={tabCount} newTab={() => { void snapshotThen(newTab); }}
        manageTabs={() => { void snapshotThen(manageTabs); }}
        openSettings={() => { selectionMenu.open(live.selection); Keyboard.dismiss(); setSettingsOpen(true); }}
        onLayout={event => {
          const { height, width } = event.nativeEvent.layout;
          setToolbar({ height, width });
        }} />}
      {!!browser.error && <Text accessibilityRole="alert" style={[browserStyles.message, browserStyles.error]}>
        {browser.error}</Text>}
      <BrowserMousePanel page={page} cancelOnLoad={cancelPageMouse} enabled={mouseEnabled}
        active={visible && !obscured} home={browser.homeVisible}>
      <View style={[StyleSheet.absoluteFill, (browser.resourceVisible || browser.homeVisible) && { display: 'none' }]}>
      {unavailable && <Text accessibilityRole="alert" style={browserStyles.message}>
        {labels('market.browserFailed')}
      </Text>}
      {!suspended && site.ready && !unavailable && !!browser.source.uri && <WebView<BrowserWebViewProps>
        key={managed.key} managedBrowserStore={managed.store} ref={browser.webview}
        mappingCertificatePolicy={certificate.policy}
        source={managed.source} style={styles.fill}
        userAgent={site.userAgent} contentMode="mobile"
        importantForAccessibility={failure || certificate.current ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={!!(failure || certificate.current)}
        incognito={managed.temporary && !managed.store} cacheEnabled={!managed.temporary} domStorageEnabled
        originWhitelist={incognito ? ['*'] : ['http://*', 'https://*']} allowFileAccess={false}
        allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
        sharedCookiesEnabled={!managed.temporary && !managed.store} thirdPartyCookiesEnabled={false}
        javaScriptCanOpenWindowsAutomatically={false} setSupportMultipleWindows={!!openChildTab && incognito}
        onOpenWindow={incognito && openChildTab ? event => {
          const url = event.nativeEvent.targetUrl;
          if (/^https?:\/\//i.test(url)) openChildTab(url);
        } : undefined}
        // Ask before first capture; Android retains successful consent for this tab's current site.
        geolocationEnabled mediaCapturePermissionGrantType="prompt" allowsInlineMediaPlayback
        injectedJavaScriptBeforeContentLoaded={injectedScript}
        injectedJavaScript={injectedScript}
        onMessage={event => {
          const { data, url } = event.nativeEvent;
          if (live.receive(data)) return;
          if (visible && data.startsWith('{"browserMenu":')) {
            try {
              const { browserMenu: point, selectedText } = JSON.parse(data);
              if (Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)) {
                const text = typeof selectedText === 'string' ? selectedText.slice(0, 16_001) : undefined;
                selectionMenu.open(live.selection, text);
                setPageMenu({ x: point[0], y: point[1] + toolbar.height });
              }
            } catch { /* Ignore malformed page messages. */ }
            return;
          }
          const handled = pageDownloads && downloads.current?.receive(data, url, pageDownloads, (id, ok) => {
            browser.webview.current?.injectJavaScript(`window.__remoteAiPageDownload?.acknowledge(${JSON.stringify(id)}, ${ok}); true;`);
          });
          if (!handled && !records.receive(event)) activity.onMessage(event);
        }}
        onFileDownload={onDownload && (event => {
          activity.reset();
          const request: BrowserDownloadRequest = event.nativeEvent;
          if (pageDownloads && (managed.store || managed.temporary || isPageDownloadUrl(request.downloadUrl))) {
            // The ordinary download manager shares the device cookie jar. Read private downloads in their WebView.
            const args = JSON.stringify([request.downloadUrl, request.downloadName ?? '', Boolean(managed.store || managed.temporary)]);
            browser.webview.current?.injectJavaScript(`window.__remoteAiPageDownload?.start(...${args}); true;`);
          } else if (!managed.temporary && !managed.store) onDownload(request);
        })}
        onLoadStart={() => { cancelPageMouse.current?.(); activity.onLoadStart(); }}
        onLoad={() => setFailure(undefined)} onLoadEnd={activity.onLoadEnd}
        onLoadProgress={activity.onLoadProgress}
        onShouldStartLoadWithRequest={request => /^https?:\/\//i.test(request.url)
          || !browser.source.uri && request.url === 'about:blank'}
        onNavigationStateChange={state => {
          browser.onNavigationStateChange(state);
          records.navigate(state);
        }}
        renderError={(_domain, code) => code === -27843
          ? <Text accessibilityRole="alert" style={browserStyles.message}>{labels('market.browserFailed')}</Text>
          : code === -27842
          ? <Text accessibilityRole="alert" style={browserStyles.message}>
            {labels('market.browserIncognitoUnavailable')}</Text>
          : certificate.current ? <MappingCertificateWarning key={certificate.current.fingerprint}
          url={certificate.current.url} fingerprint={certificate.current.fingerprint} changed={certificate.changed}
          back={() => { certificate.dismiss(); browser.navigate('goBack'); }}
          trust={() => { browser.retry(certificate.current!.url); certificate.trust(); }} /> : <BrowserLoadError
          retryUrl={failure && mappedHttpRetry(failure, mappings)} retry={url => {
            setFailure(undefined); browser.submit(url);
          }} />}
        onError={event => {
          activity.reset();
          if (!certificate.capture(event.nativeEvent)) {
            certificate.dismiss();
            setFailure(event.nativeEvent);
          }
        }} />}
      </View>
      {resource && <View key={browser.resourceGeneration}
        style={[styles.fill, (!browser.resourceVisible || browser.homeVisible) && { display: 'none' }]}>
        {resource.render({ active: visible && browser.resourceVisible && !browser.homeVisible, close })}
      </View>}
      {browser.homeVisible && <BrowserHome devices={devices} visit={browser.visit} fullscreen={fullscreen}
        bookmarks={() => setDrawer('bookmarks')} />}
      </BrowserMousePanel>
    </View>
    {visible && modeMenu && <BrowserTabMenu top={toolbar.height} anchorButton={modeMenu.button}
      dismiss={() => setModeMenu(undefined)} actions={modeMenu.kind === 'exit'
        ? [{ label: labels('market.browserExitIncognito'), icon: 'close-outline', run: exitIncognito }]
        : newTabActions(labels, privateTab => {
          const create = privateTab ? newIncognitoTab : newTab;
          if (create) void snapshotThen(create);
        })} />}
    {settingsOpen && <MappingBrowserSettings newIncognitoTab={newIncognitoTab}
      top={toolbar.height} width={toolbar.width} height={previewHeight}
      selection={selectionMenu.quote} reference={live.reference} annotate={annotation.enabled ? annotation.open : undefined} url={browser.currentUrl} title={browser.title}
      desktop={desktop} onDesktopChange={onDesktopChange}
      mouseEnabled={mouseEnabled} toggleMouse={() => { setMouseEnabled(!mouseEnabled); setSettingsOpen(false); }}
      inspector={browserInspectorAvailable && inspector ? { available: visible && Boolean(browser.currentUrl)
        && canInspect && !inspector.opening, open: () => inspector.show(page) } : undefined}
      fullscreen={() => { setSettingsOpen(false); onFullscreenChange(true); }}
      external={!browser.resourceVisible && browser.currentUrl
        ? () => { setSettingsOpen(false); void browser.openExternal(); } : undefined}
      bookmarks={() => { setSettingsOpen(false); setDrawer('bookmarks'); }}
      mappings={() => { setSettingsOpen(false); setDrawer('mappings'); }}
      search={() => { setSettingsOpen(false); setDrawer('search'); }}
      agents={() => { setSettingsOpen(false); setDrawer('agents'); }}
      history={() => { setSettingsOpen(false); setDrawer('history'); }}
      downloads={openDownloads && (() => { setSettingsOpen(false); openDownloads(); })}
      passwords={() => { setSettingsOpen(false); setDrawer('passwords'); }}
      dismiss={() => setSettingsOpen(false)} reload={() => browser.navigate('reload')} />}
    {visible && pageMenu && <BrowserTabMenu top={toolbar.height} anchor={pageMenu} dismiss={() => setPageMenu(undefined)}
      actions={[...(selectionMenu.quote ? [{ label: labels('market.browserQuoteSelection'), icon: 'text-outline' as const,
        run: selectionMenu.quote }] : []), { label: labels('market.browserReferencePage'), icon: 'link-outline', run: live.reference },
        { label: labels('market.browserAnnotateAndReference'), icon: 'pencil-outline', run: annotation.enabled ? annotation.open : undefined },
        ...(search ? [{ ...search, icon: 'search-outline' as const }] : [])]} />}
    {annotation.editor}
    {fullscreen && <BrowserFullscreenExit open={fullscreenMenuOpen} setOpen={setFullscreenMenuOpen}
      exit={() => onFullscreenChange(false)} />}
    {drawer === 'bookmarks' && <BrowserBookmarks currentUrl={browser.currentUrl} currentTitle={browser.title}
      visit={url => { setDrawer(undefined); browser.visit(url); }} close={() => setDrawer(undefined)} />}
    {drawer === 'mappings' && <BrowserPortMappings devices={devices}
      visit={url => { setDrawer(undefined); browser.visit(url); }} close={() => setDrawer(undefined)} />}
    {drawer === 'search' && <BrowserSearchEngines close={() => setDrawer(undefined)} />}
    {drawer === 'agents' && <BrowserAgentPicker close={() => setDrawer(undefined)} />}
    {drawer === 'history' && <BrowserHistory controls={records.controls} close={() => setDrawer(undefined)}
      visit={url => { setDrawer(undefined); browser.visit(url); }} />}
    {drawer === 'passwords' && <BrowserPasswords currentUrl={browser.currentUrl} fill={records.fill}
      close={() => setDrawer(undefined)} />}
    {records.candidate && <NativePasswordCapture login={records.candidate} close={records.closeCapture} />}
    {records.focus && <NativePasswordSuggestions focus={records.focus} fill={records.fill}
      close={records.closeSuggestions} manage={() => { records.closeSuggestions(); setDrawer('passwords'); }} />}
    </View>
    </SafeAreaView>;
}
