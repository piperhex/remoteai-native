interface Visibility { visible: boolean; preservePreview?: boolean; suspendMedia?: boolean }

export interface NativePageFullscreenEvent { pageFullscreen?: boolean }

/** The native child sits above the host DOM. Keep its normal layout live underneath a fullscreen player. */
export function nativeSurfaceBounds(rect: DOMRect, fullscreen: boolean, view = window) {
  if (fullscreen) return { x: 0, y: 0, width: view.innerWidth, height: view.innerHeight };
  return { x: Math.max(0, rect.x), y: Math.max(0, rect.y), width: rect.width, height: rect.height };
}

/** Serialize native placement, keeping the last rendered page beneath application overlays. */
export function nativeSurfaceSession<Request extends Visibility>(options: {
  apply: (request: Request) => Promise<void>;
  same?: (last: Request, next: Request) => boolean;
  capture: () => Promise<string>;
  preview: (image: string | null, current: () => boolean) => Promise<void>;
  failed: (reason: unknown) => void;
}) {
  let last: Request | undefined;
  let pending: Request | undefined;
  let flight: Promise<void> | undefined;
  let closed = false;
  let visible = false;
  let cancelPreview: (() => void) | undefined;
  const preserve = async (current: () => boolean) => {
    try {
      const image = await options.capture();
      if (current()) await options.preview(image, current);
    } catch (error) {
      // A failed preview must not prevent the menu or the original page from being usable.
      console.debug('Native browser overlay preview unavailable', error);
    }
  };
  // Dismissal must wait for native creation, but never for a menu snapshot or image decode.
  const previewUntilDismissed = async (current: () => boolean) => {
    let cancelled = false;
    const dismissed = new Promise<void>(resolve => {
      cancelPreview = () => { cancelled = true; resolve(); };
    });
    await Promise.race([preserve(() => !cancelled && current()), dismissed]);
    cancelPreview = undefined;
  };
  const flush = async () => {
    while (pending && !closed) {
      const request = pending; pending = undefined;
      // Hidden pages have no bounds or navigation to apply. Ignore repeated background layout events.
      if (last?.suspendMedia && request.suspendMedia && !last.visible && !request.visible) continue;
      if (last && options.same?.(last, request)) continue;
      const current = () => !closed && (!pending || pending.visible === request.visible
        && pending.preservePreview === request.preservePreview && pending.suspendMedia === request.suspendMedia);
      try {
        if (visible && !request.visible && request.preservePreview) await previewUntilDismissed(current);
        if (!current()) { last = undefined; continue; }
        await options.apply(request);
        last = request;
        visible = request.visible;
        if (!closed && (visible || !request.preservePreview)) await options.preview(null, () => !closed);
      } catch (reason) { last = undefined; if (!closed) options.failed(reason); }
    }
  };
  const start = () => {
    flight = flush().finally(() => { flight = undefined; if (pending && !closed) start(); });
  };
  return {
    update: (request: Request) => {
      if (closed) return;
      pending = request;
      if (request.suspendMedia) cancelPreview?.();
      if (!flight) start();
    },
    close: async () => { closed = true; pending = undefined; cancelPreview?.(); await flight; },
  };
}
