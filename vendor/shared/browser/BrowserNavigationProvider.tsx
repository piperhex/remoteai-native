import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { ImageAnnotationsProvider } from '../chat/ImageAnnotations';
import { useWebsiteTabs } from '../file-preview/workspace/useWebsiteTabs';
import type { BrowserResource } from '../file-preview/workspace/browserResources';
import type { BrowserClient, ManagedBrowserTab } from './automation';
import { BrowserClientContext } from '../file-preview/workspace/browserClient';
import { PdfDownloads } from '../downloads/PdfDownloads';

export const BrowserNavigationContext = createContext<{
  browser: ReturnType<typeof useWebsiteTabs>;
  openWebsite: (url: string, options?: { resolved?: boolean; resolve?: (url: string) => Promise<string> }) => void;
  openResource: (resource: BrowserResource) => void;
  openManaged: (tab: ManagedBrowserTab, client: BrowserClient, reveal?: boolean) => void;
} | null>(null);

/** Application-owned tabs survive leaving a conversation and reserve a new tab for every preview click. */
export function BrowserNavigationProvider({ children, onOpen, downloadOwner }: {
  children: ReactNode; onOpen: () => void; downloadOwner?: string;
}) {
  const browser = useWebsiteTabs({ reuseTabs: false });
  const client = useContext(BrowserClientContext);
  const subscriptions = useRef(new Map<BrowserClient, () => void>()).current;
  useEffect(() => {
    const owners = new Set([client, ...browser.tabs.flatMap(tab => tab.automationClient ?? [])]);
    for (const [owner, stop] of subscriptions) {
      if (!owners.has(owner)) { stop(); subscriptions.delete(owner); }
    }
    for (const owner of owners) {
      if (subscriptions.has(owner)) continue;
      let disposed = false;
      const subscription = owner.subscribe(event => {
        if (!disposed && event.type === 'closed') browser.remove(event.tabId);
      });
      subscriptions.set(owner, () => { disposed = true; void subscription.then(stop => stop()).catch(() => {}); });
      void subscription.catch(error => {
        if (!disposed) subscriptions.delete(owner);
        console.debug('Standalone browser subscription unavailable', error);
      });
    }
  }, [client, browser.tabs, browser.remove, subscriptions]);
  useEffect(() => () => { subscriptions.forEach(stop => stop()); subscriptions.clear(); }, [subscriptions]);
  const value = useMemo(() => ({ browser,
    openWebsite: (url: string, options?: { resolved?: boolean; resolve?: (url: string) => Promise<string> }) => {
      browser.open(url, options?.resolved, options?.resolve); onOpen();
    },
    openResource: (resource: BrowserResource) => { browser.openResource(resource); onOpen(); },
    openManaged: (tab: ManagedBrowserTab, owner: BrowserClient, reveal = true) => {
      browser.adopt(tab, owner, reveal); if (reveal) onOpen();
    },
  }), [browser, onOpen]);
  return <BrowserNavigationContext.Provider value={value}>
    <PdfDownloads owner={downloadOwner}><ImageAnnotationsProvider>{children}</ImageAnnotationsProvider></PdfDownloads>
  </BrowserNavigationContext.Provider>;
}
