import { invoke } from '@tauri-apps/api/core';
import { nativeSurfaceSession } from './nativeSurfaceSession';

interface Request {
  windowId?: string;
  incognito?: boolean;
  url: string; headers: Record<string, string>; headerOrigin: string; visible: boolean; navigate: boolean;
  bounds: { x: number; y: number; width: number; height: number };
  preservePreview?: boolean;
  suspendMedia?: boolean;
}

interface NativeTab {
  lastUrl: string;
  generation: number;
  released?: Promise<void>;
  placement?: Promise<void>;
  windowId?: string | null;
}
const nativeTabs = new Map<string, NativeTab>();

function place(tab: NativeTab, operation: () => Promise<void>) {
  const next = tab.placement ? tab.placement.then(operation, operation) : operation();
  tab.placement = next;
  return next;
}

/** A late resize from the source window must not move a live page back into a closing window. */
export function moveNativeBrowserTab(id: string, windowId: string | null) {
  const move = () => invoke<void>('browser_move_tab', { id, windowId });
  const tab = nativeTabs.get(id);
  if (!tab) return move();
  return place(tab, async () => {
    await move();
    tab.windowId = windowId;
  });
}

/** Serialize resize/navigation work and close only after pending native creation completes. */
export function nativeBrowserSession(id: string, onError: (reason: unknown) => void,
  preview: (image: string | null, current: () => boolean) => Promise<void> = async () => {}) {
  const tab = nativeTabs.get(id) ?? { lastUrl: '', generation: 0 } as NativeTab;
  nativeTabs.set(id, tab);
  const generation = ++tab.generation;
  const previous = tab.released;
  const session = nativeSurfaceSession<Request>({
    apply: async ({ preservePreview: _preview, ...request }) => {
      if (previous) await previous;
      await place(tab, async () => {
        if (tab.windowId !== undefined && tab.windowId !== (request.windowId ?? null)) return;
        await invoke('provider_browser_sync', { request: { ...request, id,
          navigate: request.navigate && request.url !== tab.lastUrl } });
        if (request.visible) tab.lastUrl = request.url;
      });
    },
    capture: async () => {
      const image = await invoke<{ mimeType: string; data: string }>('provider_browser_preview', { id });
      return `data:${image.mimeType};base64,${image.data}`;
    },
    preview, failed: onError,
  });
  return {
    update: session.update,
    close: () => {
      const release = async () => {
        await session.close();
        // React mounts the new window's surface in the same effect pass. It takes the next
        // generation and waits for old placement requests before positioning the retained WebView.
        if (tab.generation !== generation) return;
        try { await invoke('provider_browser_close', { id }); tab.lastUrl = ''; }
        finally { if (tab.generation === generation) nativeTabs.delete(id); }
      };
      tab.released = release();
      return tab.released;
    },
  };
}
