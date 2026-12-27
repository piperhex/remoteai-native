import { useMenuSelection, type BrowserReferenceActions } from '../references/menuSelection';
import { useEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import { useFrameCloseShortcut } from '../BrowserCloseShortcut';
import { ThreadContextMenu } from '../../chat/ThreadContextMenu';
import type { MarketText } from '../../provider-market/i18n';
import { interact } from '../references/page';
import { pressKey } from '../references/keyboard';
import { useSearchEngine } from '../useSearchEngine';
import { selectionSearch } from '../selectionSearch';

/** DOM events do not bubble out of an iframe. Forward the gesture only from readable documents. */
export function BrowserFrameMenu({ frame, active, reference, annotate, onPopup, t, children }: {
  frame: RefObject<HTMLIFrameElement>; active: boolean; reference?: BrowserReferenceActions; annotate?: () => void;
  onPopup: (url: string) => void; t: MarketText; children: ReactElement;
}) {
  const close = useFrameCloseShortcut();
  const shortcut = useRef(close);
  shortcut.current = close;
  const selection = useMenuSelection();
  const selectedText = useRef('');
  const search = selectionSearch(t, useSearchEngine().engine, selection.text, onPopup);
  const [open, setOpen] = useState(false);
  const selected = useRef({ reference, annotate });
  useEffect(() => {
    const element = frame.current;
    if (!element || !active) { setOpen(false); return; }
    let remove: (() => void) | undefined;
    const bind = () => {
      remove?.();
      const doc = element.contentDocument;
      if (!doc) return;
      const show = (x: number, y: number) => {
        const result = interact(doc.defaultView!, { action: 'selectedText' }, pressKey, () => {});
        selectedText.current = typeof result.selectedText === 'string' ? result.selectedText : '';
        const bounds = element.getBoundingClientRect();
        element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2,
          clientX: bounds.left + x * bounds.width / element.clientWidth,
          clientY: bounds.top + y * bounds.height / element.clientHeight }));
      };
      const menu = (event: MouseEvent) => {
        cancel();
        if (event.defaultPrevented) return;
        event.preventDefault(); show(event.clientX, event.clientY);
      };
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cancel = () => clearTimeout(timer);
      const start = (event: TouchEvent) => {
        cancel(); if (event.touches.length !== 1) return;
        const { clientX, clientY } = event.touches[0];
        timer = setTimeout(() => show(clientX, clientY), 550);
      };
      const key = (event: KeyboardEvent) => shortcut.current(event);
      doc.addEventListener('keydown', key, true);
      doc.addEventListener('contextmenu', menu);
      doc.addEventListener('touchstart', start, { passive: true });
      for (const name of ['touchend', 'touchcancel', 'touchmove', 'scroll']) doc.addEventListener(name, cancel, true);
      remove = () => {
        doc.removeEventListener('keydown', key, true);
        cancel(); doc.removeEventListener('contextmenu', menu); doc.removeEventListener('touchstart', start);
        for (const name of ['touchend', 'touchcancel', 'touchmove', 'scroll']) doc.removeEventListener(name, cancel, true);
      };
    };
    bind(); element.addEventListener('load', bind);
    return () => { remove?.(); element.removeEventListener('load', bind); };
  }, [active, frame]);
  return <ThreadContextMenu open={active && open} disabled={!active} onOpenChange={value => {
    selection.open(value ? reference : undefined, value ? selectedText.current : '');
    if (value) selected.current = { reference, annotate }; setOpen(value);
  }} menu={{ 'aria-label': t('market.browserTabActions'), items: [
    ...(selection.quote ? [{ key: 'selection', label: t('market.browserQuoteSelection'),
      onClick: () => { setOpen(false); selection.quote?.(); } }] : []),
    { key: 'reference', label: t('market.browserReferencePage'), disabled: !reference,
      onClick: () => { setOpen(false); selected.current.reference?.page(); } },
    { key: 'annotate', label: t('market.browserAnnotateAndReference'), disabled: !annotate,
      onClick: () => { setOpen(false); selected.current.annotate?.(); } },
    ...(search ? [{ key: 'search', label: search.label, onClick: () => { setOpen(false); search.run(); } }] : []),
  ] }}>{children}</ThreadContextMenu>;
}
