import type { BrowserReferenceActions } from '../browser/references/menuSelection';
import { useCallback, useContext, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Download, ExternalLink, History, KeyRound, Maximize2, Mouse, Plus, X } from 'lucide-react';
import { Checkbox } from 'antd';
import { browserFileAddress, type BrowserFileAddress } from '../file-preview/resourceAddress';
import { browserInput } from '../browser/addressInput';
import { mousePreference } from '../browser/mouse/mousePreference';
import { marketText, type MarketText } from './i18n';
import type { Language } from '@remoteai/i18n';
import { useCaptureSelectedTab, useTabAnnotationRequest } from '../browser/useTabAnnotationRequest';
import { useBrowserPageReference } from '../browser/references/useBrowserPageReference';
import { useNativePageAnnotation } from '../browser/useNativePageAnnotation';
import { useBrowserAnnotation } from '../browser/useBrowserAnnotation';
import { useSearchEngine } from '../browser/useSearchEngine';
import { selectionSearchLabel } from '../browser/selectionSearch';
import { searchUrl } from '../browser/searchEngine';
import { SearchEngineManager } from '../browser/SearchEngineManager';
import { BrowserAgentSetting } from '../browser/BrowserAgentSetting';
import { localBrowserClient } from '../file-preview/workspace/browserClient';
import { BrowserSearchSetting } from '../browser/BrowserSearchSetting';
import type { BrowserAction, BrowserDataPage, BrowserDataPageKind, BrowserPageTitle, BrowserTab } from './browserState';
import { BrowserCloseShortcut } from '../browser/BrowserCloseShortcut';
import { BrowserTabs } from './BrowserTabs';
import { BrowserToolbar } from '../browser/BrowserToolbar';
import { useBrowserBookmarks } from '../browser/bookmarks/useBrowserBookmarks';
import { BookmarkManager } from '../browser/bookmarks/BookmarkManager';
import './providerBrowser.css';
import '../browser/browserChrome.css';
import { isTauri } from '@tauri-apps/api/core';
import { IncognitoMenu, type IncognitoMenuKind } from '../browser/IncognitoMenu';
import { isDesktopApp, isHostedWebApp } from '../platform/localBackend';
import { useCompactBrowser } from '../browser/bookmarks/useCompactBrowser';
import { MobileBrowserToolbar, MobileTabManagerToolbar } from '../browser/MobileBrowserToolbar';
import { BrowserPages } from '../browser/BrowserPages';
import { BrowserMediaSuspended } from '../browser/media';
import { BrowserSiteModeSetting } from '../browser/BrowserSiteModeSetting';
import { uiText } from '../localization/uiText';
import { useMobileBrowserHome } from '../browser/useMobileBrowserHome';
import { BrowserPortMappings, BrowserPortMappingsSetting } from '../browser/BrowserPortMappings';
import { bookmarkUrl } from '../browser/bookmarks/model';
import { openWebsiteInBrowser } from '../conversation/WebsiteLinkMenu';
import { BrowserSettingsAction } from '../browser/BrowserSettings';
import { BrowserHistory } from '../browser/data/BrowserDataPanel';
import { PasswordManager } from '../browser/data/PasswordManager';
import { PasswordSuggestions } from '../browser/data/PasswordSuggestions';
import { PasswordCapture } from '../browser/data/PasswordCapture';
import { passwordFill, useBrowserRecords } from '../browser/data/useBrowserRecords';
import { BrowserFullscreenControl } from '../browser/BrowserFullscreenControl';
import { BrowserExtensions } from '../browser/extensions/BrowserExtensions';
import { ExtensionManager } from '../browser/extensions/ExtensionManager';
import { useBrowserExtensionControls } from '../browser/extensions/useBrowserExtensionControls';
import { BrowserClientContext } from '../file-preview/workspace/browserClient';
import type { BrowserClient } from '../browser/automation';
import { dataPageTitleKeys } from '../browser/data/presentation';
import { useExtensions } from '../browser/extensions/useExtensions';
import { useExtensionOptions } from '../browser/extensions/useExtensionOptions';
import type { ExtensionOptionsPage } from '../browser/extensions/optionsPage';
import { BrowserSidePanel } from '../browser/extensions/BrowserSidePanel';
import { Settings } from 'lucide-react';
import { BrowserOverlayProvider, useBrowserOverlay } from '../browser/overlays/BrowserOverlayProvider';
import { WebsiteDownloadsContext } from '../browser/downloads/context';
import type { ReorderBrowserTab } from './browserTabDrag';
import type { FindTabDrop, TabDrop } from '../browser/tabWindows/geometry';

const useMousePreference = mousePreference(() => localStorage);

export interface BrowserSurfaceProps {
  ownerDocument?: Document;
  onAnnotate?: () => void;
  onReference?: BrowserReferenceActions;
  tab: BrowserTab; active: boolean; command: { sequence: number; action: BrowserAction } | null;
  onNavigate: (url: string) => void; t: MarketText;
  onPopup: (url: string, popupId?: string) => void;
  onWindowClose?: () => void;
  onLoadingChange?: (loading: boolean) => void;
  onVisit?: (page: BrowserPageTitle) => void;
  onPageTitle?: (page: BrowserPageTitle, requested?: string) => void;
  hideForModal?: boolean;
  obscured?: boolean;
}
export interface BrowserWindowProps {
  title?: string;
  /** A resize can hide the native surface without closing its browser. */
  suspendMedia?: boolean;
  open: boolean; tabs: BrowserTab[]; activeId: string; language: Language;
  onSelect: (id: string) => void; onCloseTab: (id: string) => void; onNewTab: (incognito?: boolean) => void; onClose: () => void;
  onCloseTabs: (ids: string[]) => void; onExitIncognito: (id: string) => void;
  onReorderTab?: ReorderBrowserTab;
  onTabTitle?: (id: string, page: BrowserPageTitle, requested: string) => void;
  onDropTabOutside?: (drop: TabDrop) => void;
  onFloatTab?: (drop: TabDrop, event: PointerEvent) => boolean;
  findTabDrop?: FindTabDrop;
  popupDocument?: Document;
  onOpenDataPage: (kind: BrowserDataPageKind, opener: string, client?: BrowserClient) => void;
  onOpenExtensionOptions: (page: ExtensionOptionsPage, url: string) => void;
  onNavigate: (id: string, url: string) => void; onAction: (id: string, action: BrowserAction) => void;
  onPopup: (id: string, url: string, popupId?: string) => void;
  onOpenFile: (id: string, address: BrowserFileAddress) => void;
  commands: Record<string, BrowserSurfaceProps['command']>; Surface: ComponentType<BrowserSurfaceProps>;
}

/** Browser chrome shared by the Provider dialog and the conversation sidebar. */
export function BrowserContents(props: BrowserWindowProps & {
  fullscreen: boolean; toggleFullscreen: () => void; embedded?: boolean; actions?: ReactNode;
  onReferenced?: () => void;
  mainBrowser?: boolean; returnAtStart?: boolean; windowControls?: ReactNode; tabBarHost?: HTMLElement | null;
  onPageNavigate?: (id: string, url: string) => void; tabBarStart?: ReactNode;
}) {
  return <BrowserOverlayProvider popupDocument={props.popupDocument}>
    <BrowserMediaSuspended.Provider value={props.suspendMedia ?? !props.open}>
      <BrowserContentsView {...props} />
    </BrowserMediaSuspended.Provider>
  </BrowserOverlayProvider>;
}

function BrowserContentsView(props: Parameters<typeof BrowserContents>[0]) {
  const nativeOverlay = useBrowserOverlay();
  const downloads = useContext(WebsiteDownloadsContext);
  const { tabs, activeId, open } = props;
  const t = marketText(props.language);
  const tab = tabs.find((entry) => entry.id === activeId);
  const annotation = useBrowserAnnotation(open ? tab : undefined, props.language, props.onReferenced);
  const search = useSearchEngine();
  const narrow = useCompactBrowser();
  const compact = narrow && !isTauri();
  const mobileFullscreen = compact && props.fullscreen;
  const home = useMobileBrowserHome(props, compact, props.returnAtStart);
  const displayTab = tab && home.isHome(tab.id) ? { ...tab, url: '', title: '' } : tab;
  const [zoomAnchor, setZoomAnchor] = useState<HTMLSpanElement | null>(null);
  const [manager, setManager] = useState(false);
  const [query, setQuery] = useState('');
  const [desktopTabs, setDesktopTabs] = useState<Record<string, boolean>>({});
  const [mouseEnabled, setMouseEnabled] = useMousePreference();
  const [mappingsOpen, setMappingsOpen] = useState(false);
  const [dataPanel, setDataPanel] = useState<'history' | 'passwords'>();
  const client = useContext(BrowserClientContext);
  const reference = useBrowserPageReference({ tabs, pages: annotation.pages, enabled: open && !!props.embedded,
    referenced: props.onReferenced });
  useNativePageAnnotation({ tab: open ? tab : undefined, client, label: t('market.browserAnnotateAndReference'),
    searchLabel: selectionSearchLabel(t, search.engine, '\0'),
    search: text => props.onPopup(activeId, searchUrl(text, search.engine).href),
    selectionLabel: t('market.browserQuoteSelection'), referenceLabel: t('market.browserReferencePage'), reference: tab && reference(tab),
    close: () => props.onCloseTab(activeId), enabled: annotation.enabled, capture: annotation.open });
  const managingExtensions = tab?.dataPage?.kind === 'extensions';
  const extensionSource = managingExtensions ? tabs.find(entry => entry.id === tab.dataPage?.sourceId) : undefined;
  const extensions = useExtensions(open && (!compact || managingExtensions));
  const extensionOptions = useExtensionOptions(props, extensions);
  const extensionControls = useBrowserExtensionControls({ active: open && !compact && !tab?.incognito, tab,
    extensions, options: extensionOptions, openManager: () => props.onOpenDataPage('extensions', activeId, client) });
  const { open: extensionsOpen, popup: popupVisible, panel: sidePanel } = extensionControls;
  const requiresClient = isHostedWebApp && Object.keys(displayTab?.headers ?? {}).length > 0;
  const externalUrl = requiresClient ? '' : bookmarkUrl(displayTab?.url ?? '');
  const showManager = compact && manager;
  const submitAddress = (value: string) => {
    if (!tab) return null;
    if (value.trim().toLowerCase().startsWith('chrome-extension:')) return tab.incognito ? null : extensionOptions.submit(value);
    const file = browserFileAddress(value);
    if (file) {
      home.leave(tab.id);
      if (tab.url === file.url.href) props.onAction(tab.id, 'reload');
      else props.onOpenFile(tab.id, file);
      return file.url;
    }
    const url = browserInput(value, search.engine);
    if (url) home.navigate(tab.id, url.href);
    return url;
  };
  const selectTab = (id: string) => { props.onSelect(id); setManager(false); };
  const tabAnnotation = useTabAnnotationRequest(open && !showManager ? activeId : undefined, selectTab);
  const annotate = annotation.enabled ? tabAnnotation.annotate : undefined;
  const add = (incognito = false) => { props.onNewTab(incognito); setManager(false); setQuery(''); };
  const [privateMenu, setPrivateMenu] = useState<{ id: string; kind: IncognitoMenuKind }>();
  useEffect(() => { setPrivateMenu(undefined); }, [open, activeId]);
  const privateMenuOpen = open && privateMenu?.id === activeId;
  const incognitoMenu = (kind: IncognitoMenuKind) => <IncognitoMenu kind={kind} t={t}
    open={privateMenuOpen && privateMenu?.kind === kind} add={add} exit={() => props.onExitIncognito(activeId)}
    onOpenChange={value => setPrivateMenu(current => value ? { id: activeId, kind }
      : current?.kind === kind ? undefined : current)} />;
  const closeTabs = (ids: string[]) => {
    if (tabs.every(tab => ids.includes(tab.id))) { setManager(false); setQuery(''); }
    props.onCloseTabs(ids);
  };
  const records = useBrowserRecords({ tabs, activeId, active: open, closeTabs });
  const windowTitle = tab?.dataPage ? t(dataPageTitleKeys[tab.dataPage.kind]) : tab?.title || t('market.browserNewTab');
  useEffect(() => {
    if (props.popupDocument) props.popupDocument.title = windowTitle;
  }, [props.popupDocument, windowTitle]);
  const openDataPage = (kind: 'history' | 'passwords') => {
    if (compact) setDataPanel(kind);
    else props.onOpenDataPage(kind, activeId);
  };
  const renderDataPage = (page: BrowserDataPage, id: string) => {
    if (page.kind === 'extensions') return <ExtensionManager t={t} extensions={extensions} active={id === activeId}
      onOptions={extensionOptions.open} onPopup={extensionControls.openExtension}
      onPanel={panel => {
        if (extensionSource) props.onSelect(extensionSource.id);
        extensionControls.showPanel(panel);
      }} />;
    if (page.kind === 'searchEngines') return <SearchEngineManager t={t} search={search} />;
    if (page.kind === 'bookmarks') return <BookmarkManager t={t} create={bookmarks.create} edit={bookmarks.edit}
      visit={entry => props.onPopup(id, entry.url)} />;
    if (page.kind === 'history') return <BrowserHistory language={props.language} controls={records.controls}
      visit={url => props.onPopup(id, url)} />;
    const source = tabs.find(entry => entry.id === page.sourceId && !entry.dataPage);
    return <PasswordManager language={props.language} currentUrl={source?.url ?? ''} fill={passwordFill(source)}
      onFilled={source && (() => props.onSelect(source.id))} />;
  };
  useEffect(() => { if (!open || !compact) setDataPanel(undefined); }, [open, compact]);
  useEffect(() => { if (!open) { setManager(false); setMappingsOpen(false); } }, [open]);
  useEffect(() => {
    if (!compact || !open) return;
    const previous = document.documentElement.style.overscrollBehaviorX;
    document.documentElement.style.overscrollBehaviorX = 'none';
    return () => { document.documentElement.style.overscrollBehaviorX = previous; };
  }, [compact, open]);
  const bookmarks = useBrowserBookmarks({ tab: displayTab, t, annotation, reference: displayTab && reference(displayTab), owner: props.popupDocument,
    newIncognitoTab: isDesktopApp ? () => add(true) : undefined,
    openManager: () => props.onOpenDataPage('bookmarks', activeId),
    newFolderLabel: uiText('client.projectBrowser.newFolder', {}, props.language),
    settingsContent: dismiss => <>
      {(compact || props.mainBrowser) && <BrowserSiteModeSetting desktop={!compact || !!desktopTabs[activeId]} t={t}
        disabled={!compact}
        change={desktop => setDesktopTabs(current => ({ ...current, [activeId]: desktop }))} />}
      {compact && <BrowserSettingsAction icon={Maximize2} onClick={() => {
        dismiss(); props.toggleFullscreen();
      }}>{t('market.browserFullscreen')}</BrowserSettingsAction>}
      {compact && <Checkbox className="browser-site-mode-setting" checked={mouseEnabled}
        onChange={event => { setMouseEnabled(event.target.checked); dismiss(); }}>
        <Mouse size={20} /><span>{uiText('client.remoteDesktop.mouseControls', {}, props.language)}</span></Checkbox>}
      {(compact || props.mainBrowser) && <BrowserSettingsAction disabled={!externalUrl} icon={ExternalLink}
        onClick={() => {
        if (externalUrl) void openWebsiteInBrowser(externalUrl);
      }}>{uiText(isHostedWebApp ? 'client.terminal.openOnHostBrowser'
        : 'client.workspaceActions.openInBrowser', {}, props.language)}</BrowserSettingsAction>}
      <div className="browser-settings-divider" />
      <BrowserSettingsAction icon={History} onClick={() => { dismiss(); openDataPage('history'); }}>
        {t('market.browserHistory')}</BrowserSettingsAction>
      {downloads && <BrowserSettingsAction icon={Download} onClick={() => { dismiss(); downloads.open(); }}>
        {uiText('client.downloads.downloads', {}, props.language)}</BrowserSettingsAction>}
      <BrowserSettingsAction icon={KeyRound} onClick={() => { dismiss(); openDataPage('passwords'); }}>
        {t('market.browserPasswords')}</BrowserSettingsAction>
      {(isTauri() || tab?.automationThread) && <BrowserAgentSetting t={t}
        client={tab?.automationThread ? tab.automationClient ?? client : localBrowserClient}
        reload={() => { if (tab?.url && !tab.dataPage) props.onAction(tab.id, 'reload'); }} />}
      <BrowserSearchSetting t={t} search={search} manage={() => {
        dismiss(); props.onOpenDataPage('searchEngines', activeId);
      }} />
      {!compact && !tab?.incognito && <BrowserSettingsAction icon={Settings} onClick={() => {
        dismiss(); extensionControls.showPanel({ settings: true });
      }}>{t('market.assistantSettings')}</BrowserSettingsAction>}
      {props.mainBrowser && <BrowserPortMappingsSetting language={props.language} compact={compact}
        close={dismiss} showDialog={() => setMappingsOpen(true)}
        visit={url => { if (tab) home.navigate(tab.id, url); }} />}
    </>,
    reload: compact ? () => home.action(activeId, 'reload') : undefined,
    navigate: url => { if (tab) home.navigate(tab.id, url); },
    newTab: url => { if (tab) props.onPopup(tab.id, url); },
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [addressOpen, setAddressOpen] = useState(false);
  const toolbarMenuOpen = addressOpen || extensionsOpen || bookmarks.overlayOpen;
  // Only an inline menu behind a native child needs to hide the panel. A separate popup
  // can cover the panel and the page while both continue to render.
  const hidePanelForMenu = client.native && !nativeOverlay && toolbarMenuOpen;
  const [loadingTabs, setLoadingTabs] = useState<ReadonlySet<string>>(() => new Set());
  useCaptureSelectedTab(tabAnnotation.request, !loadingTabs.has(activeId), annotation.open);
  const loadingChanged = useCallback((id: string, loading: boolean) => {
    setLoadingTabs(current => {
      if (current.has(id) === loading) return current;
      const next = new Set(current);
      if (loading) next.add(id); else next.delete(id);
      return next;
    });
  }, []);
  useEffect(() => {
    setLoadingTabs(current => {
      const next = new Set([...current].filter(id => tabs.some(entry => entry.id === id)));
      return next.size === current.size ? current : next;
    });
  }, [tabs]);
  const tabBar = !compact && <div className="pm-browser-titlebar"
    {...bookmarks.tabDragHandlers(tabs, props.onReorderTab && {
      reorder: props.onReorderTab, select: props.onSelect, dropOutside: props.onDropTabOutside,
      findDrop: props.findTabDrop, float: props.onFloatTab })}
    data-tauri-drag-region={props.windowControls ? true : undefined}>
    {props.tabBarStart}
    <div className="pm-browser-tab-controls">
      <BrowserTabs tabs={tabs} activeId={activeId} visible={open} t={t} language={props.language} visits={records.pages}
        reference={reference} annotate={annotate} loadingTabs={loadingTabs} dragging={bookmarks.dragging} windowDragRegion={Boolean(props.windowControls)}
        select={props.onSelect} close={props.onCloseTab} closeTabs={props.onCloseTabs} menuChanged={setMenuOpen} />
      {tab?.incognito ? incognitoMenu('new') : <button aria-label={t('market.browserNewTab')}
        title={t('market.browserNewTab')} onClick={() => add()}><Plus size={17} /></button>}
    </div>
    {!props.embedded && <button className="pm-browser-close" aria-label={t('market.close')} title={t('market.close')}
      onClick={props.onClose}><X size={19} /></button>}
    {props.windowControls && <><div className="pm-browser-window-drag-region" data-tauri-drag-region />
      {props.windowControls}</>}</div>;
  return <BrowserCloseShortcut close={open && tab ? () => closeTabs([activeId]) : undefined}>
    {props.tabBarHost ? createPortal(tabBar, props.tabBarHost) : tabBar}
    {open && tab?.commandError && <div className="pm-browser-command-error" role="alert">
      <span>{t(tab.commandError)}</span>
    </div>}
    {mobileFullscreen ? <BrowserFullscreenControl t={t} exit={props.toggleFullscreen} />
      : showManager ? <MobileTabManagerToolbar t={t} count={tabs.length} query={query} setQuery={setQuery}
      close={() => setManager(false)} add={() => add()} closeAll={() => closeTabs(tabs.map(tab => tab.id))} /> : compact
      ? <MobileBrowserToolbar tab={displayTab} t={t} count={tabs.length}
        loading={Boolean(displayTab?.url && loadingTabs.has(activeId))}
        loadingLabel={uiText('client.portForwarding.loadingWebsite', {}, props.language)}
        newTab={() => add()} manage={() => { setQuery(''); setManager(true); }} settings={bookmarks.settings}
        submitAddress={submitAddress}
        home={() => { if (tab) home.show(tab.id); }} />
      : <BrowserToolbar tab={tab} loading={Boolean(tab && loadingTabs.has(tab.id))}
      active={open} overlayChanged={setAddressOpen}
      fullscreen={props.fullscreen} toggleFullscreen={props.toggleFullscreen}
      submitAddress={submitAddress}
      action={(action) => { if (tab) props.onAction(tab.id, action); }} t={t}
      actions={<>{tab?.incognito ? incognitoMenu('exit') : <BrowserExtensions t={t} extensions={extensions} controls={extensionControls} />}
        {props.actions}</>}
      zoomAnchor={setZoomAnchor} star={bookmarks.star} settings={bookmarks.settings} />}
    {!mobileFullscreen && !showManager && !(tab && home.isHome(tab.id)) && bookmarks.bar}{bookmarks.overlays}
    {mappingsOpen && <BrowserPortMappings language={props.language} close={() => setMappingsOpen(false)}
      visit={url => { if (tab) home.navigate(tab.id, url); }} />}
    {dataPanel === 'history' && <BrowserHistory language={props.language} controls={records.controls}
      close={() => setDataPanel(undefined)} visit={url => { if (tab) home.navigate(tab.id, url); }} />}
    {dataPanel === 'passwords' && <PasswordManager language={props.language} currentUrl={displayTab?.url ?? ''}
      fill={records.fill} close={() => setDataPanel(undefined)} />}
    {open && !tab?.incognito && records.candidate && <PasswordCapture login={records.candidate} t={t} close={records.closeCapture} />}
    {open && records.focus && records.fill && <PasswordSuggestions language={props.language} tabId={activeId}
      focus={records.focus} focusFirstEntry={records.focusFirstEntry}
      fill={records.fill} close={records.closeSuggestions}
      manage={() => { records.closeSuggestions(); openDataPage('passwords'); }} />}
    {open && annotation.editor}
    <div ref={annotation.pages} className="browser-content-row"><BrowserPages key="pages" browser={{ ...props, onAction: home.action, onNavigate: home.navigate,
      onCloseTab: id => closeTabs([id]) }}
      home={home.isHome} bookmarks={bookmarks.showAll} t={t} manager={showManager} compact={compact} query={query}
      desktopTabs={desktopTabs} zoomAnchor={zoomAnchor} mouseEnabled={mouseEnabled}
      blocked={!!annotation.editor || !!popupVisible || bookmarks.dragging || !nativeOverlay && (toolbarMenuOpen
        || menuOpen || privateMenuOpen || mappingsOpen || !!dataPanel || !!records.candidate || !!records.focus)}
      loadingChanged={loadingChanged}
      recordVisit={records.recordVisit} updatePage={records.updatePage} renderDataPage={renderDataPage}
      select={selectTab} annotate={annotate} reference={reference} />
    {sidePanel && !compact && !tab?.incognito && <BrowserSidePanel key={sidePanel.id ?? 'builtin'}
      selection={sidePanel} active={open && !hidePanelForMenu && !bookmarks.dragging && !dataPanel && !popupVisible}
      t={t} close={extensionControls.closePanel} />}</div>
  </BrowserCloseShortcut>;
}

export function ProviderBrowser(props: BrowserWindowProps) {
  const { open } = props;
  const [fullscreen, setFullscreen] = useState(false);
  const t = marketText(props.language);
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.focus();
    return () => { previous?.focus(); };
  }, [open]);
  return createPortal(<div className="pm-browser-backdrop" hidden={!open}>
    <section ref={dialog} role="dialog" aria-modal="true" aria-label={props.title ?? t('market.browserTitle')} tabIndex={-1}
      className={`pm-browser${fullscreen ? ' pm-browser-fullscreen' : ''}`} onKeyDown={(event) => {
        if (event.key === 'Escape') { event.stopPropagation(); fullscreen ? setFullscreen(false) : props.onClose(); }
        if (event.key === 'Tab') {
          const elements = [...(dialog.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input, iframe') ?? [])].filter((element) => element.getClientRects().length);
          const first = elements[0]; const last = elements.at(-1);
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
      <BrowserContents {...props} fullscreen={fullscreen} toggleFullscreen={() => setFullscreen(value => !value)} />
    </section>
  </div>, document.body);
}
