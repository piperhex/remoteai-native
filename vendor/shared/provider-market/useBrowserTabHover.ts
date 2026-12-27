import { useCallback, useEffect, useRef, useState, type HTMLAttributes } from 'react';
import { useBrowserOwner } from '../browser/overlays/BrowserOverlayProvider';

const OPEN_DELAY = 420;
const LEAVE_DELAY = 140;
const tabAt = (node: EventTarget | null) =>
  node instanceof Element ? node.closest<HTMLElement>('.pm-browser-tab') : null;

export function useBrowserTabHover(enabled: boolean) {
  const owner = useBrowserOwner().defaultView ?? window;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const cancel = useCallback(() => clearTimeout(timer.current), []);
  const dismiss = useCallback(() => { cancel(); setAnchor(null); }, [cancel]);
  const leave = () => { cancel(); timer.current = setTimeout(dismiss, LEAVE_DELAY); };
  const enter = (tab: HTMLElement | null) => {
    cancel();
    if (!enabled || !tab) return;
    if (anchor) setAnchor(tab);
    else timer.current = setTimeout(() => setAnchor(tab), OPEN_DELAY);
  };
  useEffect(() => {
    if (!enabled) { dismiss(); return; }
    owner.addEventListener('blur', dismiss);
    owner.addEventListener('resize', dismiss);
    owner.addEventListener('scroll', dismiss, true);
    owner.addEventListener('pointerdown', dismiss, true);
    owner.addEventListener('browser-popup-dismiss', dismiss);
    return () => {
      cancel();
      owner.removeEventListener('blur', dismiss);
      owner.removeEventListener('resize', dismiss);
      owner.removeEventListener('scroll', dismiss, true);
      owner.removeEventListener('pointerdown', dismiss, true);
      owner.removeEventListener('browser-popup-dismiss', dismiss);
    };
  }, [enabled, cancel, dismiss, owner]);
  useEffect(() => {
    if (!enabled || !anchor) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation(); dismiss();
    };
    owner.addEventListener('keydown', escape, true);
    return () => owner.removeEventListener('keydown', escape, true);
  }, [enabled, anchor, dismiss, owner]);
  const events: HTMLAttributes<HTMLDivElement> = {
    onPointerOver: event => {
      const target = tabAt(event.target);
      if (event.pointerType === 'mouse' && target !== tabAt(event.relatedTarget)) enter(target);
    },
    onPointerOut: event => { if (tabAt(event.target) !== tabAt(event.relatedTarget)) leave(); },
    onFocus: event => { if (event.target.matches('[role=tab]:focus-visible')) enter(tabAt(event.target)); },
    onBlur: dismiss,
    onKeyDown: event => { if (event.key === 'Escape') dismiss(); },
  };
  return { anchor: enabled ? anchor : null, events, cancel, leave, dismiss };
}
