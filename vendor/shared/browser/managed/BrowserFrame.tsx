import { BrowserFrameMenu } from './BrowserFrameMenu';
import { BrowserMediaSuspended } from '../media';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { BrowserSurfaceProps } from '../../provider-market/ProviderBrowser';
import { readPageIcons } from '../icons/pageIcons';
import { rememberWebsiteIcons } from '../icons/websiteIcons';
import { WebsiteDownloadsContext } from '../downloads/context';
import { observeFrameDownloads } from '../downloads/frameDownloads';
import { websitePdfResource } from '../downloads/pdfResource';
import { BrowserNavigationContext } from '../BrowserNavigationProvider';
import { PdfDownloadContext } from '../../file-preview/PdfDownload';
import { isHostedWebApp } from '../../platform/localBackend';
import { HostedBrowserSurface } from './HostedBrowserSurface';
import { restoreBrowserFrame, takeBrowserFrame, transferredAddress } from '../tabWindows/frameTransfer';

function suspendFrame(frame: HTMLIFrameElement, signal: AbortSignal) {
  // A Web host can control same-origin documents. Closing the tab releases all nested frames.
  const doc = frame.contentDocument;
  const view = doc?.defaultView;
  if (!doc || !view) return;
  const options = { capture: true, signal };
  doc.addEventListener('play', event => {
    if (event.target instanceof view.HTMLMediaElement) event.target.pause();
  }, options);
  doc.addEventListener('load', event => {
    if (event.target instanceof view.HTMLIFrameElement) suspendFrame(event.target, signal);
  }, options);
  doc.querySelectorAll<HTMLMediaElement>('video, audio').forEach(media => media.pause());
  doc.querySelectorAll('iframe').forEach(child => suspendFrame(child, signal));
}

export function BrowserFrame(props: BrowserSurfaceProps & { onError: () => void }) {
  if (isHostedWebApp) return <HostedBrowserSurface {...props} key={props.tab.url} />;
  return <WebBrowserFrame {...props} />;
}

/** Browser-hosted previews cannot retain a cross-origin document when cancelling its navigation. */
function WebBrowserFrame({ tab, active, command, onLoadingChange, onVisit, onPageTitle, onReference, onAnnotate,
  onPopup, t, onError, ownerDocument }:
  BrowserSurfaceProps & { onError: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const suspendMedia = useContext(BrowserMediaSuspended);
  const titleObserver = useRef<MutationObserver>();
  const downloads = useContext(WebsiteDownloadsContext);
  const browser = useContext(BrowserNavigationContext);
  const pdf = Boolean(useContext(PdfDownloadContext) && browser);
  const latest = { onLoadingChange, downloads, active, browser };
  const current = useRef(latest);
  current.current = latest;
  const managed = Boolean(downloads);
  const stopObserving = useRef<() => void>();
  const observeDownloads = useCallback(() => {
    stopObserving.current?.();
    if (!managed && !pdf) return;
    stopObserving.current = observeFrameDownloads(frame.current, {
      active: () => current.current.active,
      enqueue: managed ? (url, name) => current.current.downloads?.enqueue(url, name) : undefined,
      previewPdf: pdf ? (url, name) => current.current.browser?.openResource(websitePdfResource(url, name)) : undefined,
    });
  }, [managed, pdf]);
  const lastCommand = useRef(command?.sequence ?? 0);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const element = frame.current;
    if (!suspendMedia || !element) return;
    const controller = new AbortController();
    const stop = () => suspendFrame(element, controller.signal);
    element.addEventListener('load', stop, { signal: controller.signal });
    stop();
    return () => controller.abort();
  }, [suspendMedia, attempt]);
  const owner = ownerDocument ?? document;
  const arrival = useRef<{ requested: string; url?: string }>();
  if (!arrival.current || arrival.current.requested !== tab.url) {
    arrival.current = { requested: tab.url, url: transferredAddress(owner, tab.id, tab.url) };
  }
  useEffect(() => {
    observeDownloads();
    return () => stopObserving.current?.();
  }, [managed, observeDownloads]);
  useEffect(() => {
    current.current.onLoadingChange?.(true);
    return () => { titleObserver.current?.disconnect(); current.current.onLoadingChange?.(false); };
  }, [tab.url, attempt]);
  useEffect(() => {
    if (!command || command.sequence === lastCommand.current) return;
    lastCommand.current = command.sequence;
    if (command.action !== 'stop') { setAttempt(value => value + 1); return; }
    try { frame.current?.contentWindow?.stop(); }
    catch {
      // The browser blocks cross-origin window.stop(). Blank this frame to cancel its requests;
      // the address and tab remain available for a subsequent reload.
      if (frame.current) frame.current.src = 'about:blank';
    }
    current.current.onLoadingChange?.(false);
  }, [command]);
  return <BrowserFrameMenu key={attempt} frame={frame} active={active} reference={onReference}
    annotate={onAnnotate} onPopup={onPopup} t={t}>
    <iframe ref={frame} key={attempt} src={arrival.current.url ?? tab.url}
    data-browser-frame={tab.url} title={tab.title || t('market.browserNewTab')}
    allow="microphone; camera; geolocation; fullscreen"
    sandbox={`allow-scripts allow-forms allow-same-origin${managed ? ' allow-downloads' : ''}`}
    referrerPolicy="no-referrer"
    onLoad={() => {
      current.current.onLoadingChange?.(false);
      observeDownloads();
      titleObserver.current?.disconnect();
      try {
        const page = frame.current?.contentWindow;
        if (!page || page.location.href === 'about:blank') return;
        const doc = page.document;
        const saved = takeBrowserFrame(owner, tab.id, tab.url);
        if (saved) restoreBrowserFrame(doc, saved);
        const reportTitle = () => onPageTitle?.({ url: doc.URL, title: doc.title }, tab.url);
        reportTitle();
        titleObserver.current = new MutationObserver(reportTitle);
        titleObserver.current.observe(doc.head ?? doc.documentElement,
          { subtree: true, childList: true, characterData: true });
        rememberWebsiteIcons(doc.URL, readPageIcons(doc));
        onVisit?.({ url: doc.URL, title: doc.title });
      } catch {
        onPageTitle?.({ url: tab.url, title: '' });
        onVisit?.({ url: tab.url, title: tab.title });
      }
    }} onError={() => {
      current.current.onLoadingChange?.(false); onError();
    }} /></BrowserFrameMenu>;
}
