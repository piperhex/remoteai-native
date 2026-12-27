import { useContext, useEffect, useMemo, useRef } from 'react';
import { BrowserClientContext } from '../../file-preview/workspace/browserClient';
import type { BrowserWindowProps } from '../../provider-market/ProviderBrowser';
import { randomUUID } from '../../crypto/randomUUID';
import { matchesOptionsPage, ownsOptionsLocation } from './optionsPage';
import type { BrowserExtension } from './model';
import type { useExtensions } from './useExtensions';

type OptionsBrowser = Pick<BrowserWindowProps, 'open' | 'tabs' | 'onOpenExtensionOptions' | 'onCloseTabs'>;
type OptionsCatalog = Pick<ReturnType<typeof useExtensions>, 'entries' | 'catalogClient'>;
export function useExtensionOptions(browser: OptionsBrowser, catalog: OptionsCatalog) {
  const client = useContext(BrowserClientContext);
  const viewerSession = useMemo(randomUUID, [client]);
  const open = (entry: BrowserExtension, url = entry.optionsUrl) => {
    if (!entry.enabled || !entry.optionsUrl || !url || !matchesOptionsPage(entry, url)) return false;
    browser.onOpenExtensionOptions({ id: entry.id, name: entry.name, icon: entry.icon, optionsUrl: entry.optionsUrl, client }, url);
    return true;
  };
  const latest = useRef({ open, catalog }); latest.current = { open, catalog };
  const listener = useRef<Promise<() => void>>();
  useEffect(() => {
    if (!browser.open) return;
    let disposed = false;
    const subscription = client.subscribe(event => {
      if (disposed || event.type !== 'extensionOptions' || event.session !== viewerSession) return;
      const { open, catalog } = latest.current;
      const entry = catalog.entries.find(entry => entry.id === event.extension);
      if (entry) open(entry, event.url);
    });
    listener.current = subscription;
    void subscription.catch(() => {});
    return () => {
      disposed = true;
      listener.current = undefined;
      void subscription.then(stop => stop()).catch(() => {});
    };
  }, [client, viewerSession, browser.open]);
  useEffect(() => {
    if (catalog.catalogClient !== client) return;
    const removed = browser.tabs.filter(tab => tab.extensionOptions?.client === client
      && ownsOptionsLocation(tab.extensionOptions, tab.url)
      && !catalog.entries.some(entry => entry.enabled && entry.id === tab.extensionOptions?.id));
    if (removed.length) browser.onCloseTabs(removed.map(tab => tab.id));
  }, [client, browser.tabs, browser.onCloseTabs, catalog.entries, catalog.catalogClient]);
  const submit = (value: string) => {
    const url = value.trim();
    const entry = catalog.entries.find(entry => entry.enabled && matchesOptionsPage(entry, url));
    return entry && open(entry, url) ? new URL(url) : null;
  };
  return { viewerSession, open, submit, subscribed: () => listener.current };
}
