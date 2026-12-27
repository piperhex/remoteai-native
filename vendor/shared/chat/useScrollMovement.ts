import { useCallback, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';

type Viewport = Pick<Element, 'scrollTop' | 'scrollHeight' | 'clientWidth' | 'clientHeight'>;
export interface ScrollMovement {
  remember: (node: Viewport | null) => void;
  read: (node: Viewport) => number;
  hasReaderMovement: (node: Viewport) => boolean;
}

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

interface ScrollFrame { input: boolean; layoutOffset?: number }

function watchScrollFrame(node: HTMLElement, frame: ScrollFrame, following: RefObject<boolean>) {
  let animation: number | undefined;
  const expire = () => {
    if (animation !== undefined) return;
    animation = requestAnimationFrame(() => {
      frame.layoutOffset = undefined;
      frame.input = false;
      animation = undefined;
    });
  };
  const input = () => { frame.input = true; expire(); };
  const key = (event: KeyboardEvent) => { if (SCROLL_KEYS.has(event.key)) input(); };
  const drag = (event: PointerEvent) => { if (event.buttons) input(); };
  const scrollbar = (event: PointerEvent) => { if (event.target === node) input(); };
  const observer = new MutationObserver(() => {
    if (!following.current || frame.input) return;
    // Capture the offset produced by layout. A later scroll in this frame may be an intentional navigation.
    frame.layoutOffset = node.scrollTop;
    expire();
  });
  observer.observe(node, { subtree: true, childList: true, characterData: true,
    attributes: true, attributeFilter: ['style', 'open', 'hidden'] });
  node.addEventListener('wheel', input, { capture: true, passive: true });
  node.addEventListener('touchmove', input, { capture: true, passive: true });
  node.addEventListener('keydown', key, true);
  node.addEventListener('pointermove', drag, true);
  node.addEventListener('pointerdown', scrollbar, true);
  return () => {
    observer.disconnect();
    if (animation !== undefined) cancelAnimationFrame(animation);
    node.removeEventListener('wheel', input, true);
    node.removeEventListener('touchmove', input, true);
    node.removeEventListener('keydown', key, true);
    node.removeEventListener('pointermove', drag, true);
    node.removeEventListener('pointerdown', scrollbar, true);
  };
}

export function useScrollMovement(viewport: RefObject<HTMLDivElement>, following: RefObject<boolean>): ScrollMovement {
  const frame = useRef<ScrollFrame>({ input: false });
  useLayoutEffect(() => {
    if (viewport.current) return watchScrollFrame(viewport.current, frame.current, following);
  }, [viewport, following]);
  const position = useRef({ offset: 0, width: 0, height: 0, contentHeight: 0 });
  const remember = useCallback((node: Viewport | null) => {
    position.current = { offset: node?.scrollTop ?? 0,
      width: node?.clientWidth ?? 0, height: node?.clientHeight ?? 0, contentHeight: node?.scrollHeight ?? 0 };
  }, []);
  const hasReaderMovement = useCallback((node: Viewport) => {
    const previous = position.current;
    if (node.scrollTop === previous.offset) return false;
    if (frame.current.input) return true;
    if (node.clientHeight !== previous.height || node.clientWidth !== previous.width) return false;
    const clamped = previous.offset > node.scrollHeight - node.clientHeight
      && node.scrollHeight < previous.contentHeight;
    // DOM replacements can shrink and regrow the scroll range before a single scroll event is delivered.
    return !clamped && !(following.current && frame.current.layoutOffset === node.scrollTop);
  }, [following]);
  const read = useCallback((node: Viewport) => {
    const delta = node.scrollTop - position.current.offset;
    const reader = hasReaderMovement(node);
    if (!reader && delta && following.current && node.clientHeight) node.scrollTop = node.scrollHeight;
    remember(node);
    return reader ? delta : 0;
  }, [following, hasReaderMovement, remember]);
  return useMemo(() => ({ remember, read, hasReaderMovement }), [remember, read, hasReaderMovement]);
}
