import { randomUUID } from '../crypto/randomUUID';
import type { BrowserClient, ManagedBrowserTab } from '../browser/automation';
import type { MarketKey } from './i18n';
import type { BrowserFileAddress } from '../file-preview/resourceAddress';
import { matchesOptionsPage, ownsOptionsLocation, type ExtensionOptionsPage } from '../browser/extensions/optionsPage';
import { pageUrl, resolvedPageUrl, type ProviderMarketSource } from './pageLink';

export type BrowserDataPageKind = 'searchEngines' | 'history' | 'passwords' | 'bookmarks' | 'extensions';
export interface BrowserDataPage { kind: BrowserDataPageKind; sourceId?: string; client?: BrowserClient }

export interface BrowserTab {
  id: string;
  title: string;
  url: string;
  incognito?: boolean;
  headerOrigin: string;
  headers: Record<string, string>;
  history: string[];
  historyIndex: number;
  dataPage?: BrowserDataPage;
  extensionOptions?: ExtensionOptionsPage;
  /** Only an address-bar submission can register a viewer-local file in a tab. */
  localFiles?: ReadonlyMap<string, BrowserFileAddress>;
  /** Present only for conversation-owned tabs controlled by the built-in browser tools. */
  automationThread?: string;
  /** Preserve the owning computer when a conversation tab moves into the menu browser. */
  automationClient?: BrowserClient;
  destination?: ManagedBrowserTab['destination'];
  commandError?: MarketKey;
}
export type BrowserAction = 'back' | 'forward' | 'reload' | 'stop';
export interface BrowserPageTitle { url: string; title: string }
export interface BrowserTabPage extends BrowserPageTitle { requested: string }

/** A readable iframe can navigate internally while its requested src stays the same. */
export function currentTabPage(tab: BrowserTab, page?: BrowserTabPage) {
  return page && (tab.url === page.requested || tab.url === page.url) ? page : undefined;
}

export function createBrowserTab(source?: { name: string; marketSource: ProviderMarketSource }): BrowserTab {
  const url = source ? resolvedPageUrl(source.marketSource.page) : '';
  return { id: randomUUID(), title: source?.name ?? '', url,
    headerOrigin: url ? new URL(url).origin : '', headers: { ...source?.marketSource.page.headers },
    history: url ? [url] : [], historyIndex: url ? 0 : -1 };
}

export function openBrowserDataTab(tabs: BrowserTab[], kind: BrowserDataPageKind, opener: string, client?: BrowserClient) {
  const incognito = tabs.find(tab => tab.id === opener)?.incognito;
  const existing = tabs.find(tab => tab.dataPage?.kind === kind && tab.dataPage.client === client
    && Boolean(tab.incognito) === Boolean(incognito));
  const source = tabs.find(tab => tab.id === opener && !tab.dataPage);
  const sourceId = kind === 'passwords' || kind === 'extensions' ? source?.id : undefined;
  const dataPage = { kind, sourceId, client };
  if (existing) {
    return { activeId: existing.id, tabs: sourceId ? tabs.map(tab => tab.id === existing.id
      ? { ...tab, dataPage } : tab) : tabs };
  }
  const tab = { ...createBrowserTab(), incognito, dataPage };
  return { activeId: tab.id, tabs: [...tabs, tab] };
}

export function navigateTab(tab: BrowserTab, url: string): BrowserTab {
  if (tab.extensionOptions && ownsOptionsLocation(tab.extensionOptions, url)
    && (ownsOptionsLocation(tab.extensionOptions, tab.url) || matchesOptionsPage(tab.extensionOptions, url))) {
    return tab.url === url ? tab : { ...appendTabHistory(tab, url), title: tab.extensionOptions.name };
  }
  const page = pageUrl(url);
  if (!page || tab.url === url) return tab;
  const next = appendTabHistory(tab, url);
  return tab.localFiles?.has(tab.url) || ownsOptionsLocation(tab.extensionOptions, tab.url)
    ? { ...next, title: page.hostname } : next;
}

export function openExtensionOptionsTab(tabs: BrowserTab[], page: ExtensionOptionsPage, url: string) {
  const existing = tabs.find(tab => tab.extensionOptions?.client === page.client && tab.extensionOptions.id === page.id
    && ownsOptionsLocation(tab.extensionOptions, tab.url));
  if (existing) {
    // Reopening the base settings page focuses the extension's currently selected section.
    const next = new URL(url).hash ? navigateTab(existing, url) : existing;
    return { tabs: next === existing ? tabs : tabs.map(tab => tab.id === existing.id ? next : tab), activeId: existing.id };
  }
  const tab = { ...createBrowserTab(), extensionOptions: page, title: page.name, url, history: [url], historyIndex: 0 };
  return { tabs: [...tabs, tab], activeId: tab.id };
}

function appendTabHistory(tab: BrowserTab, url: string): BrowserTab {
  const history = [...tab.history.slice(0, tab.historyIndex + 1), url];
  const localFiles = tab.localFiles && new Map([...tab.localFiles].filter(([address]) => history.includes(address)));
  return { ...tab, url, history, historyIndex: history.length - 1, dataPage: undefined, localFiles };
}

export function openFileInTab(tab: BrowserTab, address: BrowserFileAddress): BrowserTab {
  const url = address.url.href;
  const next = tab.url === url ? tab : appendTabHistory(tab, url);
  const localFiles = new Map(next.localFiles);
  localFiles.set(url, address.file ? address : localFiles.get(url) ?? address);
  return { ...next, localFiles, title: address.name };
}

export function moveTab(tab: BrowserTab, direction: -1 | 1): BrowserTab {
  const historyIndex = Math.max(0, Math.min(tab.history.length - 1, tab.historyIndex + direction));
  const url = tab.history[historyIndex] ?? '';
  const title = ownsOptionsLocation(tab.extensionOptions, url) ? tab.extensionOptions?.name
    : tab.localFiles?.get(url)?.name ?? (tab.localFiles?.has(tab.url) ? pageUrl(url)?.hostname : tab.title);
  return { ...tab, historyIndex, url, title: title ?? '' };
}
