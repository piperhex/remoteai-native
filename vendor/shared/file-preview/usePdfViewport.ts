import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { pdfFocusScroll, pdfScrollAnchor, visiblePdfPages, type PdfPageLayout, type PdfVisiblePages,
  type PdfZoomFocus } from './pdfLayout';

export function usePdfElementWidth(host: RefObject<HTMLElement>) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      // A hidden tab has no layout. Keep its page sizes and sidebar until it can be measured again.
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [host]);
  return width;
}

export function usePdfViewport(host: RefObject<HTMLDivElement>, pages: readonly PdfPageLayout[], focus?: PdfZoomFocus) {
  const [visible, setVisible] = useState<PdfVisiblePages>({ first: 0, last: 0, current: 0 });
  const previous = useRef({ pages, top: 0, focus });
  const read = useCallback(() => {
    const element = host.current;
    if (!element) return;
    if (!element.clientWidth) {
      // Release offscreen canvases without replacing the reading position with a hidden tab's zero scrollTop.
      setVisible(current => current.last < 0 ? current : { ...current, last: -1 });
      return;
    }
    if (focus && focus !== previous.current.focus) {
      const position = pdfFocusScroll(pages, element.clientWidth, focus);
      if (position) { element.scrollTop = position.top; element.scrollLeft = position.left; }
    } else if (previous.current.pages !== pages) {
      // A smaller page list can clamp scrollTop during DOM mutations, before this effect runs.
      element.scrollTop = pdfScrollAnchor({ previous: previous.current.pages, next: pages,
        top: previous.current.top });
    }
    previous.current = { pages, top: element.scrollTop, focus };
    const next = visiblePdfPages(pages, element.scrollTop, element.clientHeight);
    setVisible(current => current.first === next.first && current.last === next.last && current.current === next.current
      ? current : next);
  }, [host, pages, focus]);
  useLayoutEffect(read, [read]);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    let frame = 0;
    const schedule = () => {
      // Remember scroll events immediately, including a zoom before the next animation frame.
      if (previous.current.pages === pages && element.clientWidth) previous.current.top = element.scrollTop;
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; read(); });
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    element.addEventListener('scroll', schedule, { passive: true });
    return () => {
      observer.disconnect(); element.removeEventListener('scroll', schedule); cancelAnimationFrame(frame);
    };
  }, [host, pages, read]);
  const jump = useCallback((page: number, position = 0) => {
    const element = host.current;
    const target = pages[page - 1];
    if (!element || !target) return;
    element.scrollTop = target.top + target.height * position;
    read();
  }, [host, pages, read]);
  return { ...visible, page: visible.current + 1, jump };
}
