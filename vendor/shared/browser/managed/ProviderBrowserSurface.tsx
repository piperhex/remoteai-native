import { useContext, useEffect, useRef, useState } from 'react';
import { BrowserMediaSuspended } from '../media';
import { isTauri, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Globe } from 'lucide-react';
import { useDesktopLayout } from '../../layout/useDesktopLayout';
import { uiText } from '../../localization/uiText';
import { pageUrl } from '../../provider-market/pageLink';
import type { BrowserSurfaceProps } from '../../provider-market/ProviderBrowser';
import type { BrowserPageTitle } from '../../provider-market/browserState';
import { nativeBrowserSession } from './providerBrowserSession';
import { browserMappings } from '../../port-mapping/browserMappings';
import { nativeSurfaceBounds, type NativePageFullscreenEvent } from './nativeSurfaceSession';
import { browserOverlayAttributes, hasBrowserOverlay } from './browserOverlays';
import { BrowserFrame } from './BrowserFrame';
import { useNativeZoom, type NativeZoomEvent } from '../zoom/nativeZoom';
import { useNativeBrowserPreview } from './useNativeBrowserPreview';
import { BrowserInspector } from './BrowserInspector';
import { rememberWebsiteIcons } from '../icons/websiteIcons';
import { isHostedWebApp } from '../../platform/localBackend';
import { HostedBrowserSurface } from './HostedBrowserSurface';

function browserFeedback(state: { url: string; unsupported: boolean; needsDesktop: boolean; failed: boolean }) {
  if (!state.url) return 'market.browserBlank';
  if (state.unsupported) return 'market.browserHeadersUnsupported';
  if (state.needsDesktop) return 'market.browserHeadersDesktop';
  if (state.failed) return 'market.browserFailed';
  return null;
}

export function ProviderBrowserSurface(props: BrowserSurfaceProps) {
  if (isHostedWebApp) return <HostedBrowserSurface {...props} key={props.tab.url} />;
  return <PlatformBrowserSurface {...props} />;
}

function PlatformBrowserSurface(props: BrowserSurfaceProps) {
  const { tab, active, command, onNavigate, onPopup, onLoadingChange, t, hideForModal, obscured } = props;
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pageFullscreen, setPageFullscreen] = useState(false);
  const desktop = isTauri();
  const wide = useDesktopLayout();
  const address = !desktop && wide ? pageUrl(tab.url) : null;
  // A browser never exposes a cross-origin iframe's TLS failure to its parent. A top-level
  // navigation lets the browser present its own certificate prompt for the same address.
  const openHttps = address?.protocol === 'https:' && <a href={address.href}
    target="_blank" rel="noopener noreferrer">{uiText('client.workspaceActions.openInBrowser')}</a>;
  const { image, preview } = useNativeBrowserPreview();
  const suspendMedia = useContext(BrowserMediaSuspended);
  const latest = { tab, active, pageFullscreen, onNavigate, onPopup, onLoadingChange, obscured, suspendMedia,
    onVisit: props.onVisit, onPageTitle: props.onPageTitle, onWindowClose: props.onWindowClose };
  const state = useRef(latest);
  state.current = latest;
  const refresh = useRef<() => void>();
  const nativeNavigation = useRef('');
  const lastCommand = useRef(command?.sequence ?? 0);
  const needsDesktop = !desktop && Object.keys(tab.headers).length > 0;
  const zoom = useNativeZoom('provider', desktop && !!tab.url && !failed && !unsupported);
  useEffect(() => {
    if (!desktop || !host.current) return;
    const element = host.current;
    const doc = element.ownerDocument;
    const view = doc.defaultView ?? window;
    const session = nativeBrowserSession(tab.id, (reason) => {
      setUnsupported(String(reason).includes('market.browserHeadersUnsupported')); setFailed(true);
      state.current.onLoadingChange?.(false);
    }, preview);
    let frame = 0;
    let modalVisible = false;
    const place = () => {
      const current = state.current;
      if (!current.tab.url) return;
      const bounds = element.getBoundingClientRect();
      const visible = current.active && !modalVisible && !doc.hidden && bounds.width > 0 && bounds.height > 0;
      session.update({ incognito: current.tab.incognito, url: current.tab.url, headers: current.tab.headers,
        windowId: doc.documentElement.dataset.browserWindow, headerOrigin: current.tab.headerOrigin, visible,
        suspendMedia: current.suspendMedia,
        preservePreview: !current.suspendMedia && (current.obscured || modalVisible),
        navigate: nativeNavigation.current !== current.tab.url,
        bounds: nativeSurfaceBounds(bounds, current.pageFullscreen && visible, view) });
    };
    const sync = () => {
      view.cancelAnimationFrame(frame);
      // A hidden window can stop delivering animation frames before its last placement.
      if (state.current.suspendMedia) place();
      else frame = view.requestAnimationFrame(place);
    };
    refresh.current = sync;
    const stopMappings = browserMappings.subscribe(sync);
    const unlisten = listen<{ url?: string; title?: string; popup?: boolean; popupId?: string;
      closeRequested?: boolean; loading?: boolean;
      visited?: boolean; icons?: string[]; pageTitle?: BrowserPageTitle } & NativeZoomEvent & NativePageFullscreenEvent>(
      `provider-browser-${tab.id}`, ({ payload }) => {
        zoom?.(payload);
        if (typeof payload.pageFullscreen === 'boolean') setPageFullscreen(payload.pageFullscreen);
        if (payload.closeRequested) { state.current.onWindowClose?.(); return; }
        if (payload.popup && payload.url) { state.current.onPopup(payload.url, payload.popupId); return; }
        if (typeof payload.loading === 'boolean') state.current.onLoadingChange?.(payload.loading);
        if (payload.url) {
          if (!state.current.tab.incognito) rememberWebsiteIcons(payload.url, payload.icons);
          nativeNavigation.current = payload.url;
          state.current.onNavigate(payload.url);
        }
        if (payload.pageTitle) state.current.onPageTitle?.(payload.pageTitle);
        if (payload.visited && payload.url) {
          const page = { url: payload.url, title: payload.title ?? '' };
          state.current.onVisit?.(page);
          state.current.onPageTitle?.(page);
        }
      });
    void unlisten.catch(() => setFailed(true));
    // A detached tab's layout is delivered by its own document's rendering cycle.
    const observer = new view.ResizeObserver(sync); observer.observe(element);
    // A centered phone viewport can move without changing its own width.
    if (element.parentElement) observer.observe(element.parentElement);
    const checkModal = () => {
      const visible = hasBrowserOverlay(element, Boolean(hideForModal));
      if (visible !== modalVisible) { modalVisible = visible; sync(); }
    };
    const overlays = new MutationObserver(checkModal);
    overlays.observe(doc.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: browserOverlayAttributes });
    checkModal();
    view.addEventListener('resize', sync);
    view.addEventListener('scroll', sync, true);
    doc.addEventListener('animationend', sync, true);
    doc.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      stopMappings(); refresh.current = undefined; view.cancelAnimationFrame(frame); observer.disconnect(); overlays.disconnect();
      view.removeEventListener('resize', sync); doc.removeEventListener('visibilitychange', sync);
      view.removeEventListener('scroll', sync, true); doc.removeEventListener('animationend', sync, true);
      // Listener registration failure is already surfaced above; cleanup has nothing to remove then.
      void unlisten.then((stop) => stop()).catch(() => {});
      void session.close().catch((error) => console.error('Provider browser close failed', error));
    };
  }, [desktop, tab.id, attempt, hideForModal, preview]);
  useEffect(() => { refresh.current?.(); }, [active, tab.url, obscured, pageFullscreen, suspendMedia]);
  useEffect(() => {
    if (!command || command.sequence === lastCommand.current) return;
    lastCommand.current = command.sequence;
    if (!desktop) {
      if (command.action === 'reload' && failed) { setFailed(false); setAttempt(value => value + 1); }
      return;
    }
    void invoke('provider_browser_action', { id: tab.id, action: command.action })
      .catch(() => { state.current.onLoadingChange?.(false); setFailed(true); });
  }, [command, desktop, tab.id]);
  const feedback = browserFeedback({ url: tab.url, unsupported, needsDesktop, failed });
  return <BrowserInspector id={tab.id} kind="provider" enabled={desktop} active={active && !obscured}
    pageFullscreen={pageFullscreen} t={t}>
    <div className="pm-browser-surface" ref={host} data-page-capture={desktop && !feedback ? "native" : undefined}>
    {desktop && image && !feedback && <img className="native-browser-overlay-preview" src={image}
      alt="" aria-hidden draggable={false} />}
    {feedback && <div className="pm-browser-feedback" role="status"><Globe size={32} /><p>{t(feedback)}</p>
      {failed && openHttps}
      {failed && <button onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>
        {t('market.retry')}</button>}</div>}
    {!feedback && !desktop && <BrowserFrame {...props} key={attempt} onError={() => setFailed(true)} />}
    {!desktop && !feedback && <div className="pm-browser-web-notice">{t('market.browserWebNotice')} {openHttps}</div>}
  </div></BrowserInspector>;
}
