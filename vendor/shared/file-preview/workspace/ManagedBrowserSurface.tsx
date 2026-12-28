import { useContext, useEffect, useRef, useState } from 'react';
import { BrowserMediaSuspended } from '../../browser/media';
import { listen } from '@tauri-apps/api/event';
import { Globe } from 'lucide-react';
import type { BrowserSurfaceProps } from '../../provider-market/ProviderBrowser';
import { ProviderBrowserSurface } from '../../browser/managed/ProviderBrowserSurface';
import { browserOverlayAttributes, hasBrowserOverlay } from '../../browser/managed/browserOverlays';
import { BrowserClientContext } from './browserClient';
import { placeBrowser } from './nativeBrowserPlacement';
import {
  nativeSurfaceBounds, nativeSurfaceSession, type NativePageFullscreenEvent,
} from '../../browser/managed/nativeSurfaceSession';
import { useNativeBrowserPreview } from '../../browser/managed/useNativeBrowserPreview';
import { BrowserInspector } from '../../browser/managed/BrowserInspector';
import { useNativeZoom, type NativeZoomEvent } from '../../browser/zoom/nativeZoom';
import { rememberWebsiteIcons } from '../../browser/icons/websiteIcons';
import { BrowserPreviewMenu } from '../../browser/BrowserPreviewMenu';
import { browserCommandError } from '../../browser/managed/tabCommands';

const placements = new Map<string, HTMLElement>();

export function WebsiteBrowserSurface(props: BrowserSurfaceProps) {
  if (!props.tab.automationThread) return <ProviderBrowserSurface {...props} />;
  return props.tab.automationClient
    ? <BrowserClientContext.Provider value={props.tab.automationClient}><ManagedBrowserSurface {...props} />
      </BrowserClientContext.Provider>
    : <ManagedBrowserSurface {...props} />;
}

function ManagedBrowserSurface({ tab, active, onNavigate, onLoadingChange, onPageTitle, onAnnotate, onReference,
  onPopup, t, obscured }:
  BrowserSurfaceProps) {
  const client = useContext(BrowserClientContext);
  const suspendMedia = useContext(BrowserMediaSuspended);
  const host = useRef<HTMLDivElement>(null);
  const [pageFullscreen, setPageFullscreen] = useState(false);
  const latest = { active, onNavigate, onLoadingChange, onPageTitle, obscured, pageFullscreen, suspendMedia };
  const current = useRef(latest);
  current.current = latest;
  const { image: overlayImage, preview } = useNativeBrowserPreview();
  const [image, setImage] = useState('');
  const [failure, setFailure] = useState<ReturnType<typeof browserCommandError>>();
  const zoom = useNativeZoom('conversation', client.native);
  const refresh = useRef<() => void>();
  useEffect(() => {
    let disposed = false;
    let receivedLoading = false;
    let receivedTitle = false;
    const listener = client.subscribe(event => {
      if (!disposed && event.type === 'title' && event.tabId === tab.id && event.threadId === tab.automationThread) {
        receivedTitle = true;
        if (!client.native) current.current.onNavigate(event.url);
        current.current.onPageTitle?.({ url: event.url, title: event.title });
      }
      if (!disposed && event.type === 'loading' && event.tabId === tab.id && event.threadId === tab.automationThread) {
        receivedLoading = true;
        current.current.onLoadingChange?.(event.loading);
      }
    });
    void client.request({ threadId: tab.automationThread!, command: { action: 'list' } })
      .then(reply => {
        const entry = reply.tabs?.find(entry => entry.id === tab.id);
        if (!disposed && entry) rememberWebsiteIcons(entry.url, entry.icons);
        if (!disposed && entry && !receivedTitle) current.current.onPageTitle?.({ url: entry.url, title: entry.title });
        if (!disposed && !receivedLoading) {
          current.current.onLoadingChange?.(Boolean(reply.tabs?.find(entry => entry.id === tab.id)?.loading));
        }
      })
      .catch(error => console.debug('Browser loading state unavailable', error));
    void listener.catch(error => console.debug('Browser loading subscription unavailable', error));
    return () => { disposed = true; void listener.then(stop => stop()).catch(() => {}); };
  }, [client, tab.id, tab.automationThread]);
  useEffect(() => {
    if (!client.native || !host.current) return;
    const element = host.current;
    const doc = element.ownerDocument, view = doc.defaultView ?? window;
    placements.set(tab.id, element);
    let stopped = false;
    const session = nativeSurfaceSession<Parameters<typeof placeBrowser>[0] & { preservePreview: boolean }>({
      apply: async ({ preservePreview: _preview, ...request }) => {
        await placeBrowser(request);
        if (!stopped) setFailure(undefined);
      },
      capture: async () => {
        const reply = await client.request({ threadId: tab.automationThread!, tabId: tab.id,
          command: { action: 'screenshot' } });
        const image = reply.result?.image;
        if (!image) throw new Error('Browser preview unavailable');
        return `data:${image.mimeType};base64,${image.data}`;
      },
      preview, failed: error => {
        if (stopped) return;
        const key = browserCommandError(error);
        setFailure(key);
        if (key === 'market.browserTabUnavailable') current.current.onLoadingChange?.(false);
      },
    });
    const sync = () => {
      const bounds = element.getBoundingClientRect();
      const modal = hasBrowserOverlay(element);
      const visible = current.current.active && !doc.hidden && !modal && bounds.width > 0 && bounds.height > 0;
      session.update({ threadId: tab.automationThread, tabId: tab.id,
        visible, suspendMedia: current.current.suspendMedia,
        preservePreview: !current.current.suspendMedia && Boolean(current.current.obscured || modal),
        bounds: nativeSurfaceBounds(bounds, current.current.pageFullscreen && visible, view) });
    };
    refresh.current = sync;
    const observer = new view.ResizeObserver(sync); observer.observe(element);
    if (element.parentElement) observer.observe(element.parentElement);
    const overlays = new MutationObserver(sync);
    overlays.observe(doc.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: browserOverlayAttributes });
    view.addEventListener('resize', sync); view.addEventListener('scroll', sync, true);
    doc.addEventListener('visibilitychange', sync);
    type PageEvent = { url?: string; popup?: boolean; icons?: string[]; loading?: boolean }
      & NativeZoomEvent & NativePageFullscreenEvent;
    const listener = listen<PageEvent>(
      `conversation-browser-${tab.id}`, ({ payload }) => {
      zoom?.(payload);
      if (typeof payload.loading === 'boolean') current.current.onLoadingChange?.(payload.loading);
      if (typeof payload.pageFullscreen === 'boolean') setPageFullscreen(payload.pageFullscreen);
      if (!payload.popup && payload.url) rememberWebsiteIcons(payload.url, payload.icons);
      if (!payload.popup && payload.url) current.current.onNavigate(payload.url);
    });
    void listener.catch(error => { if (!stopped) setFailure(browserCommandError(error)); }); sync();
    return () => {
      stopped = true; refresh.current = undefined; observer.disconnect(); overlays.disconnect();
      view.removeEventListener('resize', sync); view.removeEventListener('scroll', sync, true);
      doc.removeEventListener('visibilitychange', sync);
      void listener.then(stop => stop()).catch(() => {});
      // Preserve the model's tab when the user switches conversations; only release its screen placement.
      void session.close().then(() => {
        if (placements.get(tab.id) !== element) return;
        placements.delete(tab.id);
        return placeBrowser({ threadId: tab.automationThread, tabId: tab.id,
          visible: false, suspendMedia: true, bounds: { x: 0, y: 0, width: 1, height: 1 } });
      })
        .catch(error => console.debug('Browser preview already closed', error));
    };
  }, [client, tab.id, tab.automationThread, preview]);
  useEffect(() => { refresh.current?.(); }, [active, obscured, pageFullscreen, suspendMedia]);
  useEffect(() => {
    if (client.native || !active || !tab.automationThread) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        const reply = await client.request({ threadId: tab.automationThread!, tabId: tab.id,
          command: { action: 'screenshot' } });
        if (stopped) return;
        const image = reply.result?.image;
        if (image) { setImage(`data:${image.mimeType};base64,${image.data}`); setFailure(undefined); }
        if (reply.result?.url) current.current.onNavigate(reply.result.url);
        if (reply.result?.url) rememberWebsiteIcons(reply.result.url, reply.result.icons);
        if (reply.result?.url && typeof reply.result.title === 'string') {
          current.current.onPageTitle?.({ url: reply.result.url, title: reply.result.title });
        }
        if (typeof reply.result?.loading === 'boolean') current.current.onLoadingChange?.(reply.result.loading);
      } catch (error) {
        if (stopped) return;
        const key = browserCommandError(error);
        setFailure(key);
        if (key === 'market.browserTabUnavailable') { current.current.onLoadingChange?.(false); return; }
      }
      if (!stopped) timer = setTimeout(() => { void read(); }, 700);
    };
    void read();
    return () => { stopped = true; clearTimeout(timer); };
  }, [client, tab.id, tab.automationThread, active]);
  return <BrowserInspector id={tab.id} kind="conversation" enabled={client.native} active={active && !obscured}
    pageFullscreen={pageFullscreen} t={t}>
    <div ref={host} className="pm-browser-surface" data-page-capture="managed">
    {client.native && overlayImage && !failure && <img className="native-browser-overlay-preview" src={overlayImage}
      alt="" aria-hidden draggable={false} />}
    {failure && !tab.commandError && <div className="pm-browser-feedback" role="status">
      <Globe size={32} /><p>{t(failure)}</p></div>}
    {!client.native && image && !failure && <BrowserPreviewMenu active={active} source={image}
      reference={onReference} annotate={onAnnotate} onPopup={onPopup} t={t} readSelection={async () => {
        const reply = await client.request({ threadId: tab.automationThread!, tabId: tab.id, command: { action: 'selectedText' } });
        return reply.result?.selectedText ?? '';
      }}>
      <img className="website-browser-stream" src={image} alt={tab.title} tabIndex={0} />
    </BrowserPreviewMenu>}
  </div></BrowserInspector>;
}
