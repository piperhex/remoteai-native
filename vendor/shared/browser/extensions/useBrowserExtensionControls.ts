import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { BrowserClientContext } from '../../file-preview/workspace/browserClient';
import type { BrowserTab } from '../../provider-market/browserState';
import type { BrowserPanelSelection } from './BrowserSidePanel';
import type { PopupSelection } from './ExtensionPopup';
import type { BrowserExtension } from './model';
import { useExtensionActions } from './useExtensionActions';
import type { useExtensionOptions } from './useExtensionOptions';
import type { useExtensions } from './useExtensions';

export function useBrowserExtensionControls({ active, tab, extensions, options, openManager }: {
  active: boolean; tab?: BrowserTab; extensions: ReturnType<typeof useExtensions>;
  options: ReturnType<typeof useExtensionOptions>; openManager: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<BrowserPanelSelection>();
  const client = useContext(BrowserClientContext);
  const [popup, setPopup] = useState<PopupSelection>();
  const actions = useExtensionActions(client, extensions.entries, {
    tabId: tab?.id, url: tab?.url, active, menuOpen: open,
  });
  const toolbar = useRef<HTMLDivElement>(null);
  const puzzle = useRef<HTMLButtonElement>(null);
  const activation = useRef(0);
  const closePopup = useCallback(() => { activation.current++; setPopup(undefined); }, []);
  useEffect(() => { closePopup(); return closePopup; }, [tab?.id, tab?.url, active, client, closePopup]);
  useEffect(() => { if (!active) setOpen(false); }, [active]);
  useEffect(() => {
    if (panel?.id && extensions.supported && !extensions.entries.some(entry => entry.id === panel.id && entry.enabled)) {
      setPanel(undefined);
    }
  }, [extensions.entries, extensions.supported, panel?.id]);
  const showPanel = (selection: BrowserPanelSelection) => { setOpen(false); setPanel(selection); };
  const manage = () => { setOpen(false); openManager(); };
  const openExtension = async (entry: BrowserExtension) => {
    const pending = ++activation.current;
    if (popup?.id === entry.id) { closePopup(); return; }
    const effective = await actions.forClick(entry.id);
    if (pending !== activation.current || !effective?.enabled) return;
    const pin = toolbar.current?.querySelector<HTMLElement>(`[data-extension-id="${CSS.escape(entry.id)}"]`);
    const anchor = pin?.getClientRects().length ? pin : puzzle.current;
    if (effective.popupUrl && tab && anchor) {
      await options.subscribed()?.catch(() => {});
      if (pending !== activation.current) return;
      setOpen(false);
      setPopup({ ...effective, popupUrl: effective.popupUrl, anchor, tabId: tab.id,
        viewerSession: options.viewerSession });
    } else if (effective.popup) {
      void extensions.request({ action: 'open', id: entry.id });
    } else if (effective.sidePanel) showPanel({ id: entry.id, name: entry.name });
    else manage();
  };
  return { open, setOpen, manage, toolbar, puzzle, entries: actions.entries, openExtension, popup, closePopup,
    panel, showPanel, closePanel: () => setPanel(undefined) };
}
