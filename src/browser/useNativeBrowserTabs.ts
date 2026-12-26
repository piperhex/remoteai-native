import { useCallback, useEffect, useRef, useState } from 'react';
import Storage from 'expo-sqlite/kv-store';
import { closeBrowserTab, exitIncognitoTab, createBrowserHome, newBrowserTab, restoreBrowserTabs, serializeBrowserTabs,
  type NativeBrowserTab, type NativeBrowserResource } from './browserTabs';
import { mappingBrowserUrl } from '../chat/portMapping/useMappingBrowser';
import { discardResources } from '../../vendor/shared/browser/discardResources';

const MAX_TAB_PREVIEWS = 12;
const MAX_PREVIEW_CHARS = 256 * 1024;

export function useNativeBrowserTabs(scope: string) {
  const key = `remoteai:browser-tabs:${scope}`;
  const [state, setState] = useState(() => {
    try {
      const fallback = mappingBrowserUrl(Storage.getItemSync(`remoteai:browser-last-url:${scope}`) ?? '') ?? '';
      return restoreBrowserTabs(Storage.getItemSync(key), fallback);
    } catch { return restoreBrowserTabs(null, ''); }
  });
  // Renderer eviction can happen while a tab still exists. Keep its cached response until the tab closes.
  const resources = useRef(new Set<NativeBrowserResource>()).current;
  useEffect(() => {
    const live = new Set(state.tabs.flatMap(tab => tab.resource?.release ? [tab.resource] : []));
    for (const resource of resources) {
      if (!live.has(resource)) { resources.delete(resource); resource.release?.(); }
    }
    live.forEach(resource => resources.add(resource));
  }, [state.tabs, resources]);
  useEffect(() => () => {
    resources.forEach(resource => resource.release?.());
    resources.clear();
  }, [resources]);
  const saved = serializeBrowserTabs(state);
  useEffect(() => {
    try { Storage.setItemSync(key, saved); }
    catch { /* Keep the live sessions usable if saving restoration hints fails. */ }
  }, [key, saved]);
  const update = (id: string, patch: Partial<NativeBrowserTab>) => setState(current => ({ ...current,
    tabs: current.tabs.map(tab => tab.id === id ? { ...tab, ...patch } : tab) }));
  const previewOrder = useRef<string[]>([]);
  const resetPreviews = useCallback(() => {
    previewOrder.current = [];
    setState(current => ({ ...current, tabs: current.tabs.map(tab => ({ ...tab, preview: undefined })) }));
  }, []);
  const setPreview = (id: string, preview: string) => {
    const kept = [id, ...previewOrder.current.filter(previous => previous !== id)].slice(0, MAX_TAB_PREVIEWS);
    previewOrder.current = kept;
    setState(current => ({ ...current, tabs: current.tabs.map(tab => {
      if (tab.id === id) return { ...tab, preview: preview.length <= MAX_PREVIEW_CHARS ? preview : undefined };
      return tab.preview && !kept.includes(tab.id) ? { ...tab, preview: undefined } : tab;
    }) }));
  };
  const add = (url = '', resource?: NativeBrowserResource, incognito = false) => {
    const tab = { ...newBrowserTab(url), incognito, resource, title: resource?.title ?? '' };
    setState(current => ({ tabs: [...current.tabs, tab], activeId: tab.id }));
  };
  const visit = (url: string) => setState(current => ({ ...current,
    tabs: current.tabs.map(tab => tab.id === current.activeId ? { ...tab, request: { url } } : tab) }));
  const consumeRequest = (id: string, request: { url: string }) => setState(current => ({ ...current,
    tabs: current.tabs.map(tab => tab.id === id && tab.request === request
      ? { ...tab, url: request.url, request: undefined } : tab) }));
  const removeMany = (ids: string[]) => {
    const closing = new Set(ids);
    discardResources(state.tabs.filter(tab => closing.has(tab.id)).map(tab => tab.resource), () => {
      setState(current => [...closing].reduce(closeBrowserTab, current));
    });
  };
  return { ...state, update, add, visit, setPreview, resetPreviews, consumeRequest,
    exitIncognito: (id: string) => setState(current => exitIncognitoTab(current, id)),
    closeAll: () => removeMany(state.tabs.map(tab => tab.id)),
    select: (activeId: string) => setState(current => ({ ...current, activeId })),
    removeMany, remove: (id: string) => removeMany([id]) };
}
