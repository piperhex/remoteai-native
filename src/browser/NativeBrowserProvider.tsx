import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Keyboard, StatusBar, StyleSheet, View } from 'react-native';
import Storage from 'expo-sqlite/kv-store';
import { getRandomBytes } from 'expo-crypto';
import { BookmarkProvider } from '../../vendor/shared/browser/bookmarks/context';
import type { BookmarkChannel } from '../../vendor/shared/browser/bookmarks/channel';
import { useMobileBrowserRenderers } from '../../vendor/shared/browser/useMobileBrowserRenderers';
import { useTabAnnotationRequest } from '../../vendor/shared/browser/useTabAnnotationRequest';
import { ImageAnnotationsProvider } from '../../vendor/shared/chat/ImageAnnotations';
import { MappingPreview } from '../chat/portMapping/MappingPreview';
import { NativeBrowserContext } from './context';
import type { BrowserDevice } from './browserMappings';
import { useNativeBrowserTabs } from './useNativeBrowserTabs';
import { localFileResource } from './LocalFilePreview';
import { BrowserAgentProvider, useBrowserAgents } from './BrowserAgentContext';
import type { AuthSession } from '../types';
import { useBrowserSiteData } from './useBrowserSiteData';
import { useBrowserCloseShortcut } from './useBrowserNavigationGestures';
import type { SelectionReference } from '../../vendor/shared/browser/references/menuSelection';
import { BrowserTabManager } from './BrowserTabManager';
import { BrowserInspectorDock } from './inspector/BrowserInspectorDock';
import { useBrowserInspector } from './inspector/useBrowserInspector';
import { deriveNativeVaultKey } from './vaultCrypto';
import { nativeVaultKeyStorage } from './vaultKeyStorage';
import { Toast } from '../components/AppToast';
import { downloadManager } from '../downloads/manager';
import type { BrowserDownloadRequest } from '../downloads/browserDownload';
import { t } from '../i18n';
import type { PageDownloadHandlers } from './pageDownloads';
import { beginPageFile, openWebsitePdf } from './browserPdf';

const bookmarkStorage = {
  getItem: (key: string) => Storage.getItemSync(key),
  setItem: (key: string, value: string) => Storage.setItemSync(key, value),
};

/** Tab metadata outlives evicted WebViews so older pages can reopen at their last address. */
interface BrowserProviderProps {
  scope: string; baseUrl?: string; session?: AuthSession; channel?: BookmarkChannel;
  children: ReactNode; devices?: readonly BrowserDevice[];
  footer?: ReactNode; active?: boolean; onActiveChange?: (active: boolean) => void;
  onReferenced?: () => void;
  returnAtStart?: boolean;
  openDownloads?: () => void;
}

export function NativeBrowserProvider(props: BrowserProviderProps) {
  return <BrowserAgentProvider baseUrl={props.baseUrl} session={props.session}>
    <ImageAnnotationsProvider><BrowserProviderContents {...props} /></ImageAnnotationsProvider>
  </BrowserAgentProvider>;
}

function BrowserProviderContents({ scope, channel, children, devices = [], footer, active, onActiveChange,
  openDownloads, onReferenced, returnAtStart }: BrowserProviderProps) {
  const browser = useNativeBrowserTabs(scope);
  const [selectionSources] = useState(() => new Map<string, SelectionReference>());
  const [requestedVisible, setVisible] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const visible = active ?? requestedVisible;
  const { refresh } = useBrowserAgents();
  useEffect(() => { if (visible) void refresh(); }, [visible, refresh]);
  const { resident, releaseBackground } = useMobileBrowserRenderers(browser.activeId, visible, browser.tabs);
  useEffect(() => {
    const pressure = AppState.addEventListener('memoryWarning', releaseBackground);
    return () => pressure.remove();
  }, [releaseBackground]);
  useEffect(() => { if (!visible) setFullscreen(false); }, [visible]);
  const [manager, setManager] = useState(false);
  const selectTab = (id: string) => { Keyboard.dismiss(); browser.select(id); setManager(false); };
  const reference = useTabAnnotationRequest(visible && !manager ? browser.activeId : undefined, selectTab, 'reference');
  const annotation = useTabAnnotationRequest(visible && !manager ? browser.activeId : undefined, selectTab);
  const { generation, suspended, clearSiteData } = useBrowserSiteData(browser.resetPreviews);
  const [inspectorObscured, setInspectorObscured] = useState(false);
  const inspector = useBrowserInspector(browser.activeId, generation);
  const hideInspectorKeyboard = inspector.hideKeyboard;
  useEffect(() => { if (!visible) hideInspectorKeyboard(); }, [visible, hideInspectorKeyboard]);
  const dismissKeyboard = useCallback(() => {
    Keyboard.dismiss();
    hideInspectorKeyboard();
  }, [hideInspectorKeyboard]);
  const close = useCallback(() => {
    dismissKeyboard(); setVisible(false); setManager(false); setFullscreen(false); onActiveChange?.(false);
  }, [dismissKeyboard, onActiveChange]);
  const download = async (request: BrowserDownloadRequest) => {
    try {
      if (openWebsitePdf(scope, request, context.openResource)) return;
      await downloadManager.enqueueBrowser(scope, request);
      Toast.success(t('client.downloads.addedToDownloads'));
    } catch { Toast.fail(t('client.mobile.downloadFailedTryAgainLater')); }
  };
  const pageDownloads: PageDownloadHandlers = {
    begin: metadata => beginPageFile(scope, metadata, context.openResource),
    finished: () => Toast.success(t('client.downloads.addedToDownloads')),
    failed: () => Toast.fail(t('client.mobile.downloadFailedTryAgainLater')),
  };
  const hasBottomNavigation = Boolean(footer);
  const reveal = () => {
    dismissKeyboard();
    setManager(false); setVisible(true);
    onActiveChange?.(true);
  };
  const context = useMemo(() => ({ visible, hasBottomNavigation, close,
    tabs: browser.tabs.map(tab => ({ id: tab.id, at: tab.visitedAt ?? 0 })),
    closeTabs: browser.removeMany,
    clearSiteData,
    open: (url?: string) => { if (url) browser.visit(url); reveal(); },
    openTab: (url: string) => { browser.add(url); reveal(); },
    openResource: (resource: import('./browserTabs').NativeBrowserResource) => {
      browser.add(resource.url, resource); reveal();
    },
  }), [visible, hasBottomNavigation, close, onActiveChange, browser.tabs, clearSiteData]);
  const addTab = (incognito: boolean, url = '') => {
    Keyboard.dismiss(); browser.add(url, undefined, incognito); setManager(false);
  };
  const remove = (id: string) => {
    browser.remove(id);
    if (browser.tabs.length === 1 && browser.tabs[0].id === id) {
      Keyboard.dismiss(); setManager(false); setFullscreen(false);
    }
  };
  useBrowserCloseShortcut(visible, () => remove(browser.activeId));
  const closeAll = () => {
    Keyboard.dismiss(); browser.closeAll(); setManager(false); setFullscreen(false);
  };
  return <NativeBrowserContext.Provider value={context}>
    <BookmarkProvider scope={scope} channel={channel} storage={bookmarkStorage} random={getRandomBytes}
      derive={deriveNativeVaultKey} keyStorage={nativeVaultKeyStorage}>
      <View style={styles.root}>
        {visible && fullscreen && <StatusBar hidden />}
        <View style={styles.root}>
          <View style={styles.root} collapsable={false} accessibilityElementsHidden={visible}
            pointerEvents={visible ? 'none' : 'auto'}
            importantForAccessibility={visible ? 'no-hide-descendants' : 'auto'}>{children}</View>
          {/* Moving the browser offscreen keeps Android's inspector surface attached and its session alive. */}
          <View style={[styles.browserLayer, !visible && styles.offscreen]} collapsable={false}
            pointerEvents={visible ? 'auto' : 'none'} accessibilityElementsHidden={!visible}
            importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>
            <BrowserInspectorDock inspector={inspector} obscured={visible && inspectorObscured}
              fullscreen={visible && fullscreen}>
              {browser.tabs.filter(tab => resident.includes(tab.id) || tab.resource?.beforeDiscard).map(tab => {
                const selected = browser.activeId === tab.id;
                const active = visible && !manager && selected;
                return <View key={tab.id} style={[StyleSheet.absoluteFill, !active && styles.hidden]}
                  collapsable={false} pointerEvents={active ? 'auto' : 'none'} accessibilityElementsHidden={!active}
                  importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}>
                  <MappingPreview trustScope={scope} suspended={suspended} initialUrl={tab.url} resource={tab.resource}
                    files={{ create: localFileResource, select: resource => browser.update(tab.id, {
                      resource, url: resource.url, title: resource.title, preview: undefined }) }}
                    returnAtStart={returnAtStart} request={tab.request} onRequestHandled={request => browser.consumeRequest(tab.id, request)}
                    onReferenced={() => { close(); onReferenced?.(); }} visible={active} devices={devices}
                    onSelectionSource={source => {
                      if (source) selectionSources.set(tab.id, source); else selectionSources.delete(tab.id);
                    }}
                    referenceRequest={active ? reference.request : undefined}
                    annotationRequest={active ? annotation.request : undefined}
                    onDownload={download} openDownloads={openDownloads}
                    pageDownloads={tab.incognito ? { ...pageDownloads,
                      begin: metadata => pageDownloads.begin({ ...metadata, downloadUrl: undefined }),
                    } : pageDownloads}
                    inspector={selected ? inspector : undefined} onInspectorObscuredChange={setInspectorObscured}
                    desktop={tab.desktop}
                    onDesktopChange={desktop => browser.update(tab.id, { desktop, preview: undefined })}
                    fullscreen={fullscreen && active} onFullscreenChange={setFullscreen}
                    incognito={tab.incognito} newIncognitoTab={() => addTab(true)} exitIncognito={() => browser.exitIncognito(tab.id)}
                    openChildTab={url => addTab(!!tab.incognito, url)}
                    tabCount={browser.tabs.length} newTab={() => addTab(false)}
                    manageTabs={() => { inspector.close(); setManager(true); }}
                    onPreview={preview => browser.setPreview(tab.id, preview)}
                    onNavigate={(url, title) => browser.update(tab.id, {
                      url, title: title || (url === tab.url ? tab.title : ''),
                      visitedAt: url !== tab.url ? Date.now() : tab.visitedAt })} close={close} />
                </View>;
              })}
              {visible && manager && <View style={StyleSheet.absoluteFill}>
                <BrowserTabManager selectionForTab={id => selectionSources.get(id)} tabs={browser.tabs} activeId={browser.activeId} add={addTab} remove={remove}
                  closeAll={closeAll} select={selectTab} reference={reference.annotate} annotate={annotation.annotate}
                  close={() => setManager(false)} />
              </View>}
            </BrowserInspectorDock>
          </View>
        </View>
        <View style={visible && fullscreen ? styles.footerHidden : undefined}>{footer}</View>
      </View>
    </BookmarkProvider>
  </NativeBrowserContext.Provider>;
}
const styles = StyleSheet.create({
  root: { flex: 1 },
  browserLayer: { position: 'absolute', top: 0, bottom: 0, left: 0, width: '100%' },
  offscreen: { left: '100%' },
  hidden: { opacity: 0 },
  footerHidden: { display: 'none' },
});
