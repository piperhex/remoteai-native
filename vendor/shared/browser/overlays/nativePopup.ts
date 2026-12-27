import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { preparePopupDocument } from './popupDocument';
import { trackPopupPlacement } from './popupPlacement';

const stores = new WeakMap<Window, ReturnType<typeof createStore>>();

export function nativePopupStore(owner: Window) {
  let store = stores.get(owner);
  if (!store) { store = createStore(owner); stores.set(owner, store); }
  return store;
}

function createStore(owner: Window) {
  let container: HTMLElement | null = null;
  let session: AbortController | undefined;
  const listeners = new Set<() => void>();
  const publish = (next: HTMLElement | null) => {
    container = next;
    listeners.forEach(listener => listener());
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    if (isTauri() && !session) {
      const current = new AbortController();
      session = current;
      const stop = () => current.abort();
      owner.addEventListener('pagehide', stop, { once: true });
      current.signal.addEventListener('abort', () => {
        owner.removeEventListener('pagehide', stop);
        session = undefined;
        publish(null);
      }, { once: true });
      void open(owner, current, publish).catch(error => {
        if (!current.signal.aborted) console.error('Native browser popups unavailable', error);
        stop();
      });
    }
    return () => {
      listeners.delete(listener);
      queueMicrotask(() => { if (!listeners.size) session?.abort(); });
    };
  };
  return { subscribe, snapshot: () => container };
}

async function open(owner: Window, session: AbortController, publish: (container: HTMLElement) => void) {
  const { signal } = session;
  const windowId = owner.document.documentElement.dataset.browserWindow;
  const ticket = await invoke<string | null>('browser_overlay_prepare', { windowId });
  if (!ticket || signal.aborted) return;
  const popup = owner.open(ticket, '_blank', 'popup');
  if (!popup) throw new Error('Browser popup unavailable');
  const cleanups: (() => void)[] = [];
  signal.addEventListener('abort', () => {
    cleanups.splice(0).forEach(stop => stop());
    if (!popup.closed) popup.close();
  }, { once: true });
  await waitForPopup(popup, ticket);
  if (signal.aborted) return;
  cleanups.push(preparePopupDocument(popup), connectPopupEvents(owner, popup));
  cleanups.push(trackPopupPlacement(popup, () => session.abort(), owner));
  const label = windowId ? `browser-tabs-${windowId}` : 'main';
  const dismiss = () => {
    if (signal.aborted || popup.closed) return;
    popup.document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    popup.document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    owner.dispatchEvent(new Event('browser-popup-dismiss'));
  };
  // AppKit dispatches to the owning document, WebView2 reports the native window label.
  owner.addEventListener('browser-overlay-dismiss', dismiss);
  cleanups.push(() => owner.removeEventListener('browser-overlay-dismiss', dismiss));
  // A toolbar popover can have keyboard focus in either document. Let React handle Escape first.
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    if (!popup.closed && popup.document.body.childElementCount) dismiss();
  };
  for (const view of [owner, popup]) {
    view.addEventListener('keydown', escape);
    cleanups.push(() => view.removeEventListener('keydown', escape));
  }
  const unlisten = await listen<string>('browser-overlay-dismiss', ({ payload }) => {
    if (payload === label) dismiss();
  });
  if (signal.aborted) { unlisten(); return; }
  cleanups.push(unlisten);
  publish(popup.document.body);
}

async function waitForPopup(popup: Window, ticket: string) {
  await new Promise<void>((resolve, reject) => {
    const started = performance.now();
    const ready = () => {
      if (popup.closed || performance.now() - started > 5000) { reject(new Error('Browser popup unavailable')); return; }
      if (popup.location.href === ticket && popup.document.readyState === 'complete') resolve();
      else setTimeout(ready, 20);
    };
    ready();
  });
}

function connectPopupEvents(owner: Window, popup: Window) {
  // WebKit can resize the popup before its owner. Re-align rc-trigger after the toolbar has moved.
  const resize = () => {
    if (!popup.closed && popup.document.body.childElementCount) popup.dispatchEvent(new Event('resize'));
  };
  owner.addEventListener('resize', resize);
  // rc-trigger observes its popup's window. Forward owner clicks with their original targets,
  // so clicking a toolbar trigger still toggles it and clicking elsewhere dismisses its menu.
  const forward = (event: MouseEvent) => {
    const forwarded = new MouseEvent(event.type, { bubbles: true, clientX: event.clientX, clientY: event.clientY });
    Object.defineProperty(forwarded, 'target', { value: event.target });
    Object.defineProperty(forwarded, 'composedPath', { value: () => event.composedPath() });
    popup.dispatchEvent(forwarded);
  };
  for (const type of ['pointerdown', 'mousedown', 'contextmenu'] as const) owner.addEventListener(type, forward, true);
  return () => {
    owner.removeEventListener('resize', resize);
    for (const type of ['pointerdown', 'mousedown', 'contextmenu'] as const) owner.removeEventListener(type, forward, true);
  };
}
