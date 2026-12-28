import type { BrowserReferenceActions } from './references/menuSelection';
import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { BrowserTabContextMenu } from '../provider-market/BrowserTabContextMenu';
import { BrowserTabCanvas } from './zoom/BrowserTabCanvas';
import { Globe, X } from 'lucide-react';
import type { BrowserWindowProps } from '../provider-market/ProviderBrowser';
import type { MarketText } from '../provider-market/i18n';
import { BrowserWebsiteIcon } from './icons/BrowserWebsiteIcon';
import { BrowserEdgeGestures } from './BrowserEdgeGestures';
import { SwipeableBrowserPage } from './SwipeableBrowserPage';
import { DESKTOP_SITE_WIDTH } from './siteMode';
import './mobileBrowser.css';
import { BrowserHome } from './BrowserHome';
import { BrowserMousePanel } from './mouse/BrowserMousePanel';
import { useMobileBrowserRenderers } from './useMobileBrowserRenderers';
import type { BrowserDataPage, BrowserTabPage } from '../provider-market/browserState';
import { dataPageTitleKeys } from './data/presentation';
import { LocalFileSurface } from './LocalFileSurface';
import { RecentWorkbooksContext } from '../workbooks/useWorkbookPreview';
import { BrowserResourcesContext } from '../file-preview/workspace/browserResources';
import { ownsOptionsLocation } from './extensions/optionsPage';
import { ExtensionOptionsSurface } from './extensions/ExtensionOptionsSurface';

/** Keep tab cards and navigation available when an older mobile page releases its renderer. */
export function BrowserPages({ browser, t, manager, compact, query, blocked, select, loadingChanged, desktopTabs, annotate, reference,
  home, bookmarks, recordVisit, updatePage, zoomAnchor, mouseEnabled, renderDataPage }: {
  reference?: (tab: BrowserWindowProps['tabs'][number]) => BrowserReferenceActions | undefined;
  mouseEnabled?: boolean; annotate?: (id: string) => void;
  zoomAnchor: HTMLSpanElement | null;
  browser: BrowserWindowProps & { embedded?: boolean; onPageNavigate?: (id: string, url: string) => void };
  t: MarketText; manager: boolean; compact: boolean; query: string; blocked: boolean;
  select: (id: string) => void; loadingChanged: (id: string, loading: boolean) => void;
  desktopTabs: Readonly<Record<string, boolean>>;
  home: (id: string) => boolean; bookmarks: () => void;
  recordVisit?: (id: string, page: { url: string; title: string }) => void;
  updatePage: (id: string, page: BrowserTabPage) => void;
  renderDataPage: (page: BrowserDataPage, id: string) => ReactNode;
}) {
  const { tabs, activeId, Surface, commands, open } = browser;
  const recents = useContext(RecentWorkbooksContext);
  const resources = useContext(BrowserResourcesContext);
  // Reordering iframe ancestors reloads their documents, even when React keeps the same keys.
  const pageOrder = useRef<string[]>([]);
  pageOrder.current = pageOrder.current.filter(id => tabs.some(tab => tab.id === id));
  for (const tab of tabs) if (!pageOrder.current.includes(tab.id)) pageOrder.current.push(tab.id);
  const pages = [...tabs].sort((a, b) => pageOrder.current.indexOf(a.id) - pageOrder.current.indexOf(b.id));
  const { resident } = useMobileBrowserRenderers(activeId, compact && open, tabs);
  const observed = useRef(new Map<string, { requested: string; url: string }>());
  useEffect(() => {
    // Save readable in-frame navigations upon eviction. Updating a live iframe's src would reload its document.
    for (const [id, visit] of observed.current) {
      const tab = tabs.find(entry => entry.id === id);
      if (!compact || tab?.url !== visit.requested) observed.current.delete(id);
      else if (!resident.includes(id)) {
        observed.current.delete(id);
        (browser.onPageNavigate ?? browser.onNavigate)(id, visit.url);
      }
    }
  }, [tabs, compact, resident, browser.onPageNavigate, browser.onNavigate]);
  const host = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 390, height: 650 });
  useLayoutEffect(() => {
    if (manager || !open || !host.current) return;
    const element = host.current;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width && height) setViewport({ width, height });
    };
    measure();
    const observer = new ResizeObserver(measure); observer.observe(element);
    return () => observer.disconnect();
  }, [manager, open]);
  const match = (title: string, url: string) => `${title} ${url}`.toLocaleLowerCase().includes(query.toLocaleLowerCase());
  const previewStyle = { '--browser-preview-width': `${viewport.width}px`,
    '--browser-desktop-width': `${DESKTOP_SITE_WIDTH}px`,
    '--browser-desktop-scale': Math.min(1, viewport.width / DESKTOP_SITE_WIDTH),
    '--browser-preview-height': `${viewport.height}px`,
    '--browser-preview-scale': Math.max(0.1, (viewport.width - 48) / 2 / viewport.width) } as CSSProperties;
  return <div ref={host} className={`pm-browser-pages${manager ? ' browser-tab-grid' : ''}`} style={previewStyle}>
    {pages.map(entry => {
      const title = entry.dataPage ? t(dataPageTitleKeys[entry.dataPage.kind])
        : entry.title || entry.url || t('market.browserNewTab');
      const file = entry.localFiles?.get(entry.url);
      const mounted = !compact || resident.includes(entry.id)
        || Boolean((file ?? resources.get(entry.id))?.beforeDiscard);
      const options = ownsOptionsLocation(entry.extensionOptions, entry.url) ? entry.extensionOptions : undefined;
      const command = commands[entry.id];
      return <SwipeableBrowserPage key={entry.id} id={`page-${entry.id}`} role={manager ? 'group' : 'tabpanel'}
        aria-labelledby={compact ? undefined : `tab-${entry.id}`}
        enabled={manager} dismiss={() => browser.onCloseTab(entry.id)}
        style={manager ? { order: tabs.indexOf(entry) } : undefined}
        className={`pm-browser-page${entry.id === activeId ? ' browser-tab-selected' : ''}`
          + (compact && desktopTabs[entry.id] ? ' browser-site-desktop' : '')}
        hidden={manager ? !match(title, entry.url) : entry.id !== activeId}>
        {manager && <div className="browser-tab-card-header"><BrowserWebsiteIcon url={entry.url} size={16} />
          <span>{title}</span><button aria-label={t('market.browserCloseTab', { name: title })}
            onClick={() => browser.onCloseTab(entry.id)}><X size={18} /></button></div>}
        {entry.dataPage ? open && !manager && (entry.id === activeId
          || entry.dataPage.kind === 'bookmarks' || entry.dataPage.kind === 'extensions')
          && renderDataPage(entry.dataPage, entry.id)
          : <BrowserTabCanvas key="surface" id={entry.id} language={browser.language} desktop={!compact}
          anchor={!compact && open && entry.id === activeId && !blocked ? zoomAnchor : null}
          manager={manager} covered={home(entry.id)}>
          {mounted && file && <RecentWorkbooksContext.Provider value={entry.incognito ? undefined : recents}>
            <LocalFileSurface address={file} t={t}
              active={open && entry.id === activeId && !blocked && !manager && !home(entry.id)}
              key={JSON.stringify([entry.url, command?.action === 'reload' ? command.sequence : 0])}
              select={selected => browser.onOpenFile(entry.id, { ...file, file: selected })} />
          </RecentWorkbooksContext.Provider>}
          {mounted && options && <ExtensionOptionsSurface page={options} url={entry.url} t={t}
            active={open && entry.id === activeId && !blocked && !manager && !home(entry.id)} command={command ?? null}
            onPopup={url => browser.onPopup(entry.id, url)}
            onNavigate={(url, title) => {
              if (url !== entry.url) (browser.onPageNavigate ?? browser.onNavigate)(entry.id, url);
              if (title) updatePage(entry.id, { url, title, requested: url });
            }} />}
          {mounted && !file && !options && <Surface tab={entry} ownerDocument={browser.popupDocument}
            onReference={open && entry.id === activeId && !manager ? reference?.(entry) : undefined}
            onAnnotate={open && entry.id === activeId && !blocked && !manager && annotate
              ? () => annotate(entry.id) : undefined}
            active={open && entry.id === activeId && !blocked && !manager && !home(entry.id)}
            command={commands[entry.id] ?? null} hideForModal={browser.embedded} obscured={blocked}
            onNavigate={url => (browser.onPageNavigate ?? browser.onNavigate)(entry.id, url)}
            onPopup={(url, popupId) => browser.onPopup(entry.id, url, popupId)}
            onWindowClose={() => browser.onCloseTab(entry.id)}
            onPageTitle={(page, requested = page.url) => {
              updatePage(entry.id, { ...page, requested }); browser.onTabTitle?.(entry.id, page, requested);
            }}
            onVisit={page => {
              if (compact && page.url !== entry.url && /^https?:\/\//i.test(page.url)) {
                observed.current.set(entry.id, { requested: entry.url, url: page.url });
              } else observed.current.delete(entry.id);
              recordVisit?.(entry.id, page);
            }}
            onLoadingChange={loading => loadingChanged(entry.id, loading)} t={t} />}
          {!mounted && manager && !home(entry.id) && <div className="pm-browser-feedback" aria-hidden>
            <Globe size={64} />
          </div>}
        </BrowserTabCanvas>}
        {home(entry.id) && <BrowserHome t={t} width={viewport.width} bookmarks={bookmarks}
          visit={url => browser.onNavigate(entry.id, url)} />}
        {mouseEnabled && compact && <BrowserMousePanel home={home(entry.id)}
          active={open && !manager && !blocked && entry.id === activeId} />}
        {manager && <><BrowserTabContextMenu compact tab={entry} tabs={tabs} t={t}
          closeTabs={browser.onCloseTabs} reference={reference?.(entry)} annotate={annotate}>
          {(gesture, expanded) => <button {...gesture} className="browser-tab-select" aria-label={title}
            aria-pressed={entry.id === activeId} aria-haspopup="menu" aria-expanded={expanded}
            onClick={() => select(entry.id)} />}
        </BrowserTabContextMenu><span className="browser-tab-card-url">{entry.url || title}</span></>}
      </SwipeableBrowserPage>;
    })}
    {manager && !tabs.some(entry => match(entry.title || t('market.browserNewTab'), entry.url))
      && <p className="browser-tab-empty">{t('market.browserNoMatchingTabs')}</p>}
    {compact && !manager && !blocked && <BrowserEdgeGestures action={action => browser.onAction(activeId, action)} />}
  </div>;
}
