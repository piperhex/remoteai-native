import { useLayoutEffect, type MutableRefObject, type RefObject } from 'react';
import type { ScrollMovement } from './useScrollMovement';

const VIRTUAL_LAYOUT_RESTORED = 'chat-virtual-layout-restored';
const BOTTOM_TOLERANCE = 2;

export interface VirtualScrollAnchor { root: Element; bottom: boolean; anchor?: Element; top: number; offset: number }
interface ScrollSurface { following: MutableRefObject<boolean>; movement: ScrollMovement }
const surfaces = new WeakMap<Element, ScrollSurface>();
const owners = new WeakMap<VirtualScrollAnchor, ScrollSurface>();

/** Explicit follow state survives height changes that temporarily clamp a paused reader to the bottom. */
export function captureVirtualScroll(root: Element | null, following?: boolean): VirtualScrollAnchor | null {
  if (!root) return null;
  const surface = surfaces.get(root);
  const bottom = following ?? surface?.following.current ?? (!root.hasAttribute('data-history-newer')
    && root.scrollHeight - root.scrollTop - root.clientHeight <= BOTTOM_TOLERANCE);
  const top = root.getBoundingClientRect().top;
  const anchor = bottom ? undefined : [...root.querySelectorAll('[data-message-id], [data-viewport-content]')]
    .find(node => node.getBoundingClientRect().bottom > top);
  const snapshot = { root, bottom, anchor, top: anchor?.getBoundingClientRect().top ?? top, offset: root.scrollTop };
  if (surface) owners.set(snapshot, surface);
  return snapshot;
}

export function restoreVirtualScroll(snapshot: VirtualScrollAnchor) {
  const { root, bottom, anchor, top } = snapshot;
  const owner = owners.get(snapshot);
  // A deferred measurement may finish after the reader scrolls, jumps to latest or switches conversations.
  if (owner && (surfaces.get(root) !== owner || owner.following.current !== bottom
    || owner.movement.hasReaderMovement(root))) return;
  if (bottom) root.scrollTop = root.scrollHeight;
  else if (anchor?.isConnected && root.contains(anchor)) {
    const change = anchor.getBoundingClientRect().top - top;
    if (Math.abs(change) > 1) root.scrollTop += change;
  }
  snapshot.offset = root.scrollTop;
  root.dispatchEvent(new CustomEvent(VIRTUAL_LAYOUT_RESTORED, { detail: { bottom } }));
}

/** Virtual layout corrections are not reader scrolls, including when image decoding follows the commit. */
export function useVirtualScroll({ viewport, following, movement, scope }: {
  viewport: RefObject<HTMLDivElement>; following: MutableRefObject<boolean>; movement: ScrollMovement;
  scope?: string | null;
}) {
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node) return;
    surfaces.set(node, { following, movement });
    const restored = () => movement.remember(node);
    node.addEventListener(VIRTUAL_LAYOUT_RESTORED, restored);
    return () => {
      surfaces.delete(node);
      node.removeEventListener(VIRTUAL_LAYOUT_RESTORED, restored);
    };
  }, [viewport, following, movement, scope]);
}
