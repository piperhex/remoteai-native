import { useContext, useEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { message } from 'antd';
import { useImageAnnotationTarget } from '../../chat/ImageAnnotations';
import { randomUUID } from '../../crypto/randomUUID';
import type { BrowserClient } from '../automation';
import { BrowserClientContext } from '../../file-preview/workspace/browserClient';
import { uiText } from '../../localization/uiText';
import { pageUrl } from '../../provider-market/pageLink';
import type { BrowserTab } from '../../provider-market/browserState';
import { withFrameLayout } from './frameLayout';
import { interact } from './page';
import { pressKey } from './keyboard';
import type { BrowserReferenceActions } from './menuSelection';
import { quoteBrowserPage, type PageCommand } from './session';

const noSubscription = () => () => {};
type Runner = (command: PageCommand | { action: 'selectedText' }) => Promise<unknown>;

function frameRunner(frame: HTMLIFrameElement): Runner {
  return async command => {
    if (command.action === 'selectedText') {
      const view = frame.contentWindow;
      return view && frame.contentDocument ? interact(view, command, pressKey, () => {}) : {};
    }
    return withFrameLayout(frame, async () => {
      const view = frame.contentWindow;
      const doc = frame.contentDocument;
      if (!frame.isConnected || !view || !doc) throw new Error('market.browserTabUnavailable');
      if (command.action === 'screenshot') {
        const { default: render } = await import('html2canvas');
        const canvas = await render(doc.documentElement, { windowWidth: view.innerWidth, windowHeight: view.innerHeight,
          width: view.innerWidth, height: view.innerHeight, x: view.scrollX, y: view.scrollY, logging: false, useCORS: true });
        return { image: { mimeType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', .8).split(',')[1] } };
      }
      if (command.action === 'navigate') { view.location.assign(command.url); return { dispatched: true }; }
      if (command.action === 'reload') { view.location.reload(); return { dispatched: true }; }
      if (command.action === 'stop') { view.stop(); return { stopped: true }; }
      const result = interact(view, { ...command, snapshotId: randomUUID() }, pressKey, () => {});
      if (result.error) throw new Error(result.error === 'stale' ? 'market.browserStaleReference' : 'market.browserFailed');
      return result;
    });
  };
}

function pageTransport(container: HTMLElement, tab: BrowserTab, client: BrowserClient) {
  const frame = container.querySelector<HTMLIFrameElement>('iframe[data-browser-frame]');
  const threadId = tab.automationThread;
  let run: Runner | undefined;
  if (threadId) {
    const owner = tab.automationClient ?? client;
    run = async command => (await owner.request({ threadId, tabId: tab.id, command })).result;
  } else if (container.querySelector('[data-page-capture="native"]') && isTauri()) {
    run = command => invoke('provider_browser_interact', { request: { threadId: 'viewer', tabId: tab.id, command } });
  } else if (frame?.contentDocument && frame.contentDocument.URL !== 'about:blank') {
    run = frameRunner(frame);
  }
  return { run, doc: frame?.contentDocument };
}

export function useBrowserPageReference(options: {
  pages: RefObject<HTMLDivElement>; tabs: BrowserTab[]; enabled: boolean; referenced?: () => void;
}) {
  const target = useImageAnnotationTarget();
  const receiver = useSyncExternalStore(target?.subscribe ?? noSubscription, () => target?.current);
  const client = useContext(BrowserClientContext);
  const releases = useRef(new Map<string, Set<() => void>>()).current;
  useEffect(() => {
    for (const [id, callbacks] of releases) if (!options.tabs.some(tab => tab.id === id)) {
      callbacks.forEach(dispose => dispose()); releases.delete(id);
    }
  }, [options.tabs, releases]);
  useEffect(() => () => { releases.forEach(callbacks => callbacks.forEach(dispose => dispose())); releases.clear(); }, [releases]);
  const latestTabs = useRef(options.tabs);
  latestTabs.current = options.tabs;
  return (tab: BrowserTab): BrowserReferenceActions | undefined => {
    if (!options.enabled || !receiver?.browser || tab.dataPage || tab.extensionOptions || tab.localFiles?.has(tab.url)
      || tab.automationThread && tab.automationThread !== receiver.browser.threadId
      || !pageUrl(tab.url) || Object.keys(tab.headers).length) return;
    const current = () => target?.current === receiver
      && latestTabs.current.some(item => item.id === tab.id && item.url === tab.url);
    const containerForTab = () => options.pages.current?.querySelector<HTMLElement>(`[id="page-${CSS.escape(tab.id)}"]`);
    const done = () => { options.referenced?.(); requestAnimationFrame(() => receiver.focus()); };
    const readSelection = async () => {
      const container = containerForTab();
      if (!current() || !container) return '';
      const result = await pageTransport(container, tab, client).run?.({ action: 'selectedText' });
      return result && typeof result === 'object' && 'selectedText' in result && typeof result.selectedText === 'string'
        ? result.selectedText : '';
    };
    const quoteSelection = (text: string) => {
      if (current() && text.trim() && receiver.browser?.add({ messageId: randomUUID(), text, source: 'browser' })) done();
    };
    const page = async () => {
      if (!target || target.current !== receiver) return;
      const container = containerForTab();
      if (!container) return;
      const { run, doc } = pageTransport(container, tab, client);
      const dispose = (callback: () => void) => {
        const callbacks = releases.get(tab.id) ?? new Set();
        callbacks.add(callback); releases.set(tab.id, callbacks);
        return () => callbacks.delete(callback);
      };
      try {
        const added = await quoteBrowserPage({ receiver: receiver.browser!, current: () => target.current === receiver
          && container.isConnected, url: doc && pageUrl(doc.URL) ? doc.URL : tab.url,
          title: doc?.title || tab.title, page: run && { run, dispose }, uuid: randomUUID });
        if (added) done();
      } catch { void message.error({ content: uiText('client.errors.theOperationFailedPleaseTryAgain'), style: { maxWidth: 400 } }); }
    };
    return { readSelection, quoteSelection, page };
  };
}
