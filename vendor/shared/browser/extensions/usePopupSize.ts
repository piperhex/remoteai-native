import { useEffect, useRef, useState } from 'react';
import type { usePanelTransport } from './usePanelTransport';

export const initialPopupSize = { width: 320, height: 100 };
type Size = typeof initialPopupSize;
const initialMeasureMs = 50;
const measureIntervalMs = 500;
const maxRetryMs = 4000;
const maxLayoutPasses = 3;
const initialRetryWindowMs = 1500;

function sameSize(previous: Size | undefined, next: Size) {
  return previous?.width === next.width && previous.height === next.height;
}

export function usePopupSize(transport: ReturnType<typeof usePanelTransport>) {
  const [size, setSize] = useState<Size>();
  const request = useRef(transport.request);
  request.current = transport.request;
  useEffect(() => {
    if (!transport.ready) return;
    let stopped = false, timer: ReturnType<typeof setTimeout>, delay = initialMeasureMs;
    let allocated: Size | undefined, passes = 0;
    const retryUntil = performance.now() + initialRetryWindowMs;
    const measure = async () => {
      try {
        const { popupSize } = await request.current({ action: 'measure' });
        if (stopped) return;
        if (popupSize === undefined) throw new Error('Popup measurement unavailable');
        if (popupSize && Number.isFinite(popupSize.width) && Number.isFinite(popupSize.height)
          && popupSize.width > 0 && popupSize.height > 0) {
          // Give responsive documents a layout at their measured size while the WebView is still parked.
          if (passes < maxLayoutPasses && !sameSize(allocated, popupSize)) {
            allocated = popupSize;
            passes++;
            await request.current({ action: 'resize', ...popupSize });
          } else {
            passes = maxLayoutPasses;
            delay = measureIntervalMs;
            setSize(previous => sameSize(previous, popupSize) ? previous : popupSize);
          }
        }
      } catch {
        // Navigation can retire the initial document during the first measurement.
        if (!stopped && performance.now() >= retryUntil) {
          setSize(previous => previous ?? allocated ?? initialPopupSize);
          passes = maxLayoutPasses;
          delay = Math.min(maxRetryMs, Math.max(measureIntervalMs, delay * 2));
        }
      }
      if (!stopped) timer = setTimeout(() => void measure(), delay);
    };
    void measure();
    return () => { stopped = true; clearTimeout(timer); };
  }, [transport.ready, transport.session]);
  return size;
}
