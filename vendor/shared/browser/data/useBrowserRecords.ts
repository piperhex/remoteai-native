import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { currentTabPage, type BrowserTab, type BrowserTabPage } from '../../provider-market/browserState';
import { useBrowserData } from './context';
import { browserUrl, loginOrigin, type Login } from './model';
import { newDataId, validateLogin } from './crypto';
import type { DataControls } from './clear';
import { usePasswordSuggestions } from './usePasswordSuggestions';
import type { PasswordFill } from './passwordFocus';
import { ownsOptionsLocation } from '../extensions/optionsPage';

export function useBrowserRecords(options: {
  tabs: BrowserTab[]; activeId: string; active: boolean; closeTabs: (ids: string[]) => void;
}) {
  const { store, vault, random } = useBrowserData(), observed = useRef(new Map<string, { url: string; at: number }>());
  const recorded = useRef(new Map<string, string>());
  const tabs = useRef(options.tabs); tabs.current = options.tabs;
  const [pages, setPages] = useState(() => new Map<string, BrowserTabPage>());
  const [candidate, setCandidate] = useState<Login>();
  const desktop = isTauri(), closeCapture = useCallback(() => setCandidate(undefined), []);
  useEffect(() => {
    for (const tab of options.tabs) {
      const previous = observed.current.get(tab.id);
      if (!browserUrl(tab.url) || previous?.url === tab.url || tab.automationThread) continue;
      const at = Date.now(); observed.current.set(tab.id, { url: tab.url, at });
    }
    for (const id of observed.current.keys()) if (!options.tabs.some(tab => tab.id === id)) observed.current.delete(id);
    for (const id of recorded.current.keys()) if (!options.tabs.some(tab => tab.id === id)) recorded.current.delete(id);
    setPages(current => {
      const retained = new Map(current);
      for (const [id, page] of current) {
        const tab = options.tabs.find(tab => tab.id === id);
        if (!tab || !currentTabPage(tab, page)) retained.delete(id);
      }
      return retained.size === current.size ? current : retained;
    });
  }, [options.tabs, store, random]);
  const updatePage = useCallback((id: string, page: BrowserTabPage) => {
    if (!browserUrl(page.url) && !ownsOptionsLocation(tabs.current.find(tab => tab.id === id)?.extensionOptions, page.url)) return;
    const title = page.title.trim().slice(0, 512);
    setPages(current => {
      const old = current.get(id);
      if (old?.requested === page.requested && old.url === page.url && old.title === title) return current;
      return new Map(current).set(id, { ...page, title });
    });
  }, []);
  const recordVisit = useCallback((id: string, page: { url: string; title: string }) => {
    const tab = tabs.current.find(entry => entry.id === id);
    if (!tab || tab.incognito || !browserUrl(page.url)) return;
    const previous = recorded.current.get(id);
    recorded.current.set(id, page.url);
    if (previous === page.url) return;
    try { store.visit({ id: newDataId(random), kind: 'visit', url: page.url, title: page.title.slice(0, 512), at: Date.now() }); }
    catch { /* The store exposes persistence failures in the browser data UI. */ }
  }, [store, random]);
  const active = options.tabs.find(tab => tab.id === options.activeId && !tab.dataPage && !tab.incognito);
  const fill = useMemo(() => passwordFill(active), [active?.id, active?.url, active?.automationThread]);
  const suggestions = usePasswordSuggestions(active, options.active, fill);
  useEffect(() => {
    if (!desktop || !options.active || !active) return;
    const unlisten = listen<Login>(`browser-login-${active.id}`, event => {
      if (validateLogin(event.payload) && !vault.snapshot().entries.some(entry => entry.origin === event.payload.origin
        && entry.username === event.payload.username && entry.password === event.payload.password)) setCandidate(event.payload);
    }).catch(() => undefined);
    return () => { void unlisten.then(stop => stop?.()); };
  }, [desktop, options.active, active?.id, vault]);
  useEffect(() => {
    if (!desktop || !options.active || !active || !loginOrigin(active.url) || active.automationThread) return;
    let stopped = false, busy = false;
    const capture = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const login = await invoke<unknown>('provider_browser_password', { id: active.id,
          request: { action: 'take' } });
        if (!stopped && validateLogin(login)) {
          const existing = vault.snapshot().entries.find(entry => entry.origin === login.origin
            && entry.username === login.username && entry.password === login.password);
          if (!existing) setCandidate(login);
        }
      } catch { /* Blank, closed or navigating pages have no login form to observe. */ }
      finally { busy = false; }
    };
    void capture();
    const timer = setInterval(() => void capture(), 2000);
    return () => { stopped = true; clearInterval(timer); };
  }, [desktop, options.active, active?.id, active?.url, vault]);
  const controls: DataControls = {
    tabs: options.tabs.filter(tab => !tab.dataPage).map(tab => ({ id: tab.id, at: observed.current.get(tab.id)?.at ?? 0 })),
    closeTabs: options.closeTabs,
    clearSiteData: desktop ? request => invoke('provider_browser_clear_data', { request }) : undefined,
  };
  return { controls, candidate, closeCapture, recordVisit, updatePage, pages, ...suggestions };
}

export function passwordFill(tab: BrowserTab | undefined): PasswordFill | undefined {
  if (!isTauri() || !tab || tab.incognito || tab.automationThread || !loginOrigin(tab.url)) return undefined;
  return async (login, focus) => {
    const { origin, username, password } = login;
    const focusId = focus?.id;
    if (username && (!focus || focus.stage === 'username')) {
      const filled = await invoke<boolean>('provider_browser_password', { id: tab.id,
        request: { action: 'fillUsername', identity: { origin, username }, focusId } });
      if (filled) return;
    }
    if (focus?.stage === 'username') throw new Error('password-fill');
    const done = await invoke<boolean>('provider_browser_password', { id: tab.id,
      request: { action: 'fill', login: { origin, username, password }, focusId } });
    if (!done) throw new Error('password-fill');
  };
}
