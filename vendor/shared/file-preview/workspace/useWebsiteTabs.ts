import { nearestRegularTab } from '../../browser/incognitoTabs';
import { useCallback, useContext, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { message } from 'antd';
import { createBrowserTab, moveTab, navigateTab, openFileInTab, openBrowserDataTab, openExtensionOptionsTab,
  type BrowserAction, type BrowserDataPageKind, type BrowserPageTitle, type BrowserTab }
  from '../../provider-market/browserState';
import { pageUrl } from '../../provider-market/pageLink';
import { browserMappings } from '../../port-mapping/browserMappings';
import type { BrowserSurfaceProps } from '../../provider-market/ProviderBrowser';
import { FileEnvironmentContext } from '../../conversation/fileEnvironment';
import { uiText } from '../../localization/uiText';
import type { ManagedBrowserTab } from '../../browser/automation';
import { BrowserClientContext } from './browserClient';
import { useManagedTabCommands } from './useManagedTabCommands';
import { browserCommandError } from '../../browser/managed/tabCommands';
import { browserResourcePage, useBrowserResources, type BrowserResource } from './browserResources';
import { discardResources } from '../../browser/discardResources';
import { remainingBrowserTabs, reorderBrowserTabs } from '../../provider-market/browserTabCommands';
import type { BrowserFileAddress } from '../resourceAddress';
import { ownsOptionsLocation, type ExtensionOptionsPage } from '../../browser/extensions/optionsPage';

interface BrowserState {
  tabs: BrowserTab[]; activeId: string; commands: Record<string, BrowserSurfaceProps['command']>;
}
const emptyState = (): BrowserState => ({ tabs: [], activeId: '', commands: {} });
function pageTitle(url: string) {
  const page = pageUrl(url);
  if (!page) return '';
  const name = page.pathname.split('/').filter(Boolean).at(-1);
  return name ? `${name} · ${page.hostname}` : page.hostname;
}

function visitResource(tab: BrowserTab, resource: BrowserResource): BrowserTab {
  if (tab.url === resource.url) return { ...tab, title: resource.title };
  const history = [...tab.history.slice(0, tab.historyIndex + 1), resource.url];
  return { ...tab, url: resource.url, title: resource.title, history, historyIndex: history.length - 1 };
}

/** Reserve tabs before resolving remote URLs, so rapid clicks cannot replace or reorder pages. */
export function useWebsiteTabs({ reuseTabs = true }: { reuseTabs?: boolean } = {}) {
  const environment = useContext(FileEnvironmentContext);
  const client = useContext(BrowserClientContext);
  const [state, setState] = useState<BrowserState>(emptyState);
  const { resources, clear: clearResources } = useBrowserResources();
  const sources = useRef(new Map<string, string>());
  const requests = useRef(new Map<string, symbol>());
  const sequence = useRef(0);
  const currentTabs = useRef(state.tabs); currentTabs.current = state.tabs;
  const editableResource = useCallback((id: string) => {
    const tab = currentTabs.current.find(tab => tab.id === id);
    return tab?.localFiles?.get(tab.url) ?? resources.get(id);
  }, [resources]);
  const update = useCallback((change: (state: Pick<BrowserState, 'tabs' | 'activeId'>) =>
    Pick<BrowserState, 'tabs' | 'activeId'>) => setState(state => {
    const next = change(state);
    return next === state ? state : { ...state, ...next };
  }), []);
  const { run: managedCommand, forget, clear, feedback } = useManagedTabCommands(currentTabs, client, update);
  const reset = useCallback(() => {
    clear(); sources.current.clear(); requests.current.clear(); clearResources(); setState(emptyState());
  }, [clear, clearResources]);
  const pageNavigate = useCallback((id: string, url: string) => {
    const resource = browserResourcePage(resources.get(id), url);
    setState(current => ({ ...current, tabs: current.tabs.map(tab => {
      if (tab.id !== id) return tab;
      if (tab.url === url) return tab;
      if (ownsOptionsLocation(tab.extensionOptions, url)) return navigateTab(tab, url);
      if (!resource && !pageUrl(url)) return tab;
      return resource ? visitResource(tab, resource) : { ...navigateTab(tab, url), title: pageTitle(url) };
    }) }));
  }, [resources]);
  const onTabTitle = useCallback((id: string, page: BrowserPageTitle, requested: string) => {
    const title = page.title.trim().slice(0, 512) || pageTitle(page.url);
    if (!title) return;
    setState(current => {
      const index = current.tabs.findIndex(tab => tab.id === id && tab.title !== title
        && (tab.url === requested || tab.url === page.url));
      if (index < 0) return current;
      const tabs = [...current.tabs];
      tabs[index] = { ...tabs[index], title };
      return { ...current, tabs };
    });
  }, []);
  const navigate = useCallback(async (id: string, url: string, options: {
    resolved?: boolean; resolve?: (url: string) => Promise<string>;
  } = {}) => {
    if (!pageUrl(url)) return;
    if (managedCommand(id, { action: 'navigate', url })) return;
    const request = Symbol(); requests.current.set(id, request);
    try {
      const resolve = options.resolve ?? environment?.resolveWebsite;
      const localMapping = browserMappings.matches(new URL(url));
      const address = resolve && !options.resolved && !localMapping ? await resolve(url) : url;
      if (requests.current.get(id) === request) pageNavigate(id, address);
    } catch {
      if (requests.current.get(id) === request) void message.error({
        content: uiText('client.conversation.couldNotOpenTheLinkPleaseTryAgainShortly'),
        style: { maxWidth: 400, marginInline: 'auto' },
      });
    } finally {
      if (requests.current.get(id) === request) requests.current.delete(id);
    }
  }, [environment, pageNavigate, managedCommand]);
  const add = useCallback((url = '', options: { resolved?: boolean; resolve?: (url: string) => Promise<string>;
    incognito?: boolean } = {}) => {
    const tab = { ...createBrowserTab(), title: pageTitle(url), incognito: options.incognito };
    setState(current => ({ ...current, tabs: [...current.tabs, tab], activeId: tab.id }));
    if (url) void navigate(tab.id, url, options);
    return tab.id;
  }, [navigate]);
  const onNewTab = useCallback((incognito = false) => add('', { incognito }), [add]);
  const ensureInitialTab = useCallback(() => {
    // A link can queue its tab before the browser view mounts but render after it.
    const tab = { ...createBrowserTab(), incognito: false };
    setState(current => current.tabs.length ? current : { ...current, tabs: [tab], activeId: tab.id });
  }, []);
  const open = useCallback((url: string, resolved = false, resolve?: (url: string) => Promise<string>) => {
    if (!pageUrl(url)) return;
    const source = `${resolved}:${url}`;
    const existing = reuseTabs ? sources.current.get(source) : undefined;
    if (existing) { setState(current => ({ ...current, activeId: existing })); return; }
    sources.current.set(source, add(url, { resolved, resolve }));
  }, [add, reuseTabs]);
  const selectResource = useCallback((key: string) => {
    const entry = [...resources].find(([id, resource]) => {
      if (resource.key !== key) return false;
      // A pasted file URL can share the tab with a chat attachment. Leave local drafts intact.
      const tab = currentTabs.current.find(tab => tab.id === id);
      return !tab?.localFiles?.get(tab.url)?.beforeDiscard && !tab?.localFiles?.has(resource.url);
    });
    if (!entry) return undefined;
    const [id, resource] = entry;
    requests.current.delete(id);
    // An explicit second open reads the latest workbook and can restore a cleared recent entry.
    // Simply switching between live tabs must leave both the selected sheet and the history alone.
    const reload = resource.reloadOnReopen ? { action: 'reload' as const, sequence: ++sequence.current } : undefined;
    setState(current => ({ ...current, activeId: id,
      commands: reload ? { ...current.commands, [id]: reload } : current.commands, tabs: current.tabs.map(tab => {
      if (tab.id !== id || tab.url === resource.url) return tab;
      const history = [...tab.history.slice(0, tab.historyIndex + 1), resource.url];
      return { ...tab, url: resource.url, title: resource.title, history, historyIndex: history.length - 1 };
    }) }));
    return resource.url;
  }, [resources]);
  const openResource = useCallback((resource: BrowserResource) => {
    if (reuseTabs && selectResource(resource.key)) {
      if (![...resources.values()].includes(resource)) resource.release?.();
      return;
    }
    const tab = { ...createBrowserTab(), title: resource.title, url: resource.url,
      history: [resource.url], historyIndex: 0 };
    resources.set(tab.id, resource);
    setState(current => ({ ...current, tabs: [...current.tabs, tab], activeId: tab.id }));
  }, [resources, selectResource, reuseTabs]);
  const removeTabs = useCallback((ids: string[]) => {
    const closed = new Set(ids);
    closed.forEach(id => {
      forget(id);
      resources.get(id)?.release?.(); resources.delete(id); requests.current.delete(id);
    });
    sources.current.forEach((value, key) => { if (closed.has(value)) sources.current.delete(key); });
    setState(current => {
      const commands = { ...current.commands }; closed.forEach(id => { delete commands[id]; });
      return { ...remainingBrowserTabs(current.tabs, current.activeId, ids), commands };
    });
  }, [forget, resources]);
  const remove = useCallback((id: string) => removeTabs([id]), [removeTabs]);
  const closeApprovedTabs = useCallback((ids: string[]) => {
    const manual: string[] = [];
    for (const id of new Set(ids)) {
      const tab = currentTabs.current.find(entry => entry.id === id);
      if (!tab?.automationThread) { manual.push(id); continue; }
      forget(id);
      const command = { action: 'close' } as const;
      void (tab.automationClient ?? client).request({ threadId: tab.automationThread, tabId: id, command })
        .then(() => removeTabs([id])).catch(error => {
          const key = browserCommandError(error);
          if (key === 'market.browserTabUnavailable') removeTabs([id]); else feedback(id, key);
        });
    }
    if (manual.length) removeTabs(manual);
  }, [client, feedback, forget, removeTabs]);
  const closeTabs = useCallback((ids: string[], after?: () => void) => {
    discardResources([...new Set(ids)].map(editableResource), () => { closeApprovedTabs(ids); after?.(); });
  }, [closeApprovedTabs, editableResource]);
  const close = useCallback((id: string, after?: () => void) => closeTabs([id], after), [closeTabs]);
  const action = useCallback((id: string, action: BrowserAction) => {
    if (managedCommand(id, { action })) return;
    const entry = currentTabs.current.find(tab => tab.id === id);
    if ((!isTauri() || resources.has(id) || entry?.localFiles?.size || entry?.extensionOptions)
      && (action === 'back' || action === 'forward')) {
      requests.current.delete(id);
      setState(current => ({ ...current, tabs: current.tabs.map(tab => {
        if (tab.id !== id) return tab;
        const next = moveTab(tab, action === 'back' ? -1 : 1);
        const resource = browserResourcePage(resources.get(id), next.url);
        if (ownsOptionsLocation(next.extensionOptions, next.url)) return next;
        return { ...next, title: next.localFiles?.get(next.url)?.name ?? resource?.title ?? pageTitle(next.url) };
      }) }));
      return;
    }
    const command = { action, sequence: ++sequence.current };
    setState(current => ({ ...current, commands: { ...current.commands, [id]: command } }));
  }, [managedCommand, resources]);
  const openFile = (id: string, address: BrowserFileAddress) => {
    requests.current.delete(id);
    setState(current => {
      const tab = current.tabs.find(entry => entry.id === id);
      if (!tab) return current;
      if (tab.automationThread) {
        const local = openFileInTab(createBrowserTab(), address);
        return { ...current, tabs: [...current.tabs, local], activeId: local.id };
      }
      return { ...current, tabs: current.tabs.map(entry => entry.id === id ? openFileInTab(entry, address) : entry) };
    });
  };
  const adopt = useCallback((tab: ManagedBrowserTab, owner = client, select = true) => {
    const previous = currentTabs.current.find(entry => entry.id === tab.id);
    if (previous?.automationClient && previous.automationClient !== owner) forget(tab.id);
    setState(current => ({ ...current, activeId: select || !current.activeId ? tab.id : current.activeId,
      tabs: current.tabs.some(entry => entry.id === tab.id)
      ? current.tabs.map(entry => entry.id === tab.id && entry.automationThread === tab.threadId
        && entry.automationClient !== owner ? { ...entry, automationClient: owner } : entry)
      : [...current.tabs, { ...createBrowserTab(), ...tab, title: tab.title || pageTitle(tab.url),
        automationThread: tab.threadId, automationClient: owner }] }));
  }, [client, forget]);
  const showTab = (tab: BrowserTab) => setState(current => ({ ...current, activeId: tab.id,
    tabs: current.tabs.some(entry => entry.id === tab.id)
      ? current.tabs.map(entry => entry.id === tab.id ? tab : entry) : [...current.tabs, tab] }));
  const onAction = useCallback((id: string, command: BrowserAction) => {
    if (command === 'reload' || command === 'back' || command === 'forward') {
      discardResources([editableResource(id)], () => action(id, command));
    } else action(id, command);
  }, [action, editableResource]);
  return { ...state, open, reset, adopt, remove, resources, openResource, selectResource, onTabTitle, showTab,
    onOpenFile: (id: string, file: BrowserFileAddress) =>
      discardResources([editableResource(id)], () => openFile(id, file)),
    onOpenExtensionOptions: (page: ExtensionOptionsPage, url: string) =>
      setState(current => ({ ...current, ...openExtensionOptionsTab(current.tabs, page, url) })),
    onCloseTab: close, onCloseTabs: closeTabs, onNewTab, ensureInitialTab,
    onExitIncognito: (id: string, windowTabs = currentTabs.current) => {
      if (!windowTabs.find(tab => tab.id === id)?.incognito) return;
      const regular = nearestRegularTab(windowTabs, id);
      const exit = () => {
        removeTabs([id]);
        if (!regular) return onNewTab(false);
        setState(current => ({ ...current, activeId: regular.id }));
        return regular.id;
      };
      const confirm = editableResource(id)?.beforeDiscard;
      if (confirm) { confirm(exit); return; }
      return exit();
    },
    onReorderTab: (id: string, targetId: string, after: boolean) =>
      setState(current => ({ ...current, tabs: reorderBrowserTabs(current.tabs, id, targetId, after) })),
    onOpenDataPage: (kind: BrowserDataPageKind, opener: string, owner?: typeof client) =>
      setState(current => ({ ...current, ...openBrowserDataTab(current.tabs, kind, opener, owner) })),
    onSelect: (activeId: string) => setState(current => ({ ...current, activeId })),
    onNavigate: (id: string, url: string) =>
      discardResources([editableResource(id)], () => { void navigate(id, url); }),
    onPageNavigate: pageNavigate,
    onPopup: (id: string, url: string, popupId?: string) => {
      const opener = currentTabs.current.find(tab => tab.id === id);
      if (!opener || !(pageUrl(url) || (popupId && url === 'about:blank'))) return;
      if (!popupId) return add(url, { resolved: true, incognito: opener.incognito });
      const tab = { ...createBrowserTab(), id: popupId, url, title: pageTitle(url), incognito: opener.incognito,
        history: [url], historyIndex: 0, headers: opener.headers, headerOrigin: opener.headerOrigin };
      setState(current => ({ ...current, tabs: [...current.tabs, tab], activeId: tab.id }));
      return tab.id;
    }, onAction };
}
