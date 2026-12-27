import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { History } from 'lucide-react';
import type { MarketText } from '../provider-market/i18n';
import { useBrowserAddressInput } from './useBrowserAddressInput';
import { useAddressSuggestions } from './useAddressSuggestions';
import './browserAddress.css';
import { useBrowserOverlay } from './overlays/BrowserOverlayProvider';
import { usePopupAnchor } from './overlays/usePopupAnchor';

function dismissOutsidePopup(input: HTMLInputElement, list: HTMLElement, close: () => void) {
  const outside = (event: PointerEvent) => {
    const path = event.composedPath();
    if (path.includes(input) || path.includes(list)) return;
    close();
    input.blur();
  };
  // Native page presses are forwarded to the popup document, toolbar presses stay in the owner.
  const documents = [input.ownerDocument, list.ownerDocument];
  documents.forEach(doc => doc.addEventListener('pointerdown', outside, true));
  return () => documents.forEach(doc => doc.removeEventListener('pointerdown', outside, true));
}

export function BrowserAddressField({ address, context, active, invalid, change, submit, blur, overlayChanged, t }: {
  address: string; context: string; active: boolean; invalid: boolean; change: (value: string) => void;
  submit: (value: string) => void; blur: () => void; overlayChanged: (open: boolean) => void; t: MarketText;
}) {
  const input = useBrowserAddressInput(address), listId = useId();
  const selected = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const menu = useAddressSuggestions({ address, context, active, change, choose: submit });
  const overlay = useBrowserOverlay();
  const popupStyle = usePopupAnchor(input.ref, Boolean(overlay && menu.open));
  useEffect(() => {
    if (overlay && menu.open && input.ref.current && list.current) {
      return dismissOutsidePopup(input.ref.current, list.current, menu.close);
    }
  }, [input.ref, overlay, menu.open, menu.close]);
  useLayoutEffect(() => {
    overlayChanged(menu.open);
    return () => overlayChanged(false);
  }, [menu.open, overlayChanged]);
  useEffect(() => { selected.current?.scrollIntoView({ block: 'nearest' }); }, [menu.index]);
  const suggestions = menu.open && <div ref={list} id={listId} role="listbox" data-browser-popup
      style={popupStyle} aria-label={t('market.browserHistory')}
      className="browser-address-suggestions" onMouseDown={event => event.preventDefault()}>
      {menu.suggestions.map((entry, index) => <div key={entry.url} id={`${listId}-${index}`}
        ref={index === menu.index ? selected : undefined} role="option" aria-selected={index === menu.index}
        className="browser-address-suggestion" onClick={() => menu.select(entry.url)}>
        <History size="1.15em" aria-hidden="true" />
        <span className="browser-address-suggestion-text">
          <span className="browser-address-suggestion-title">{entry.title || entry.url}</span>
          <span className="browser-address-suggestion-url" dir="ltr">{entry.url}</span>
        </span>
      </div>)}
    </div>;
  return <>
    <input {...input} dir="ltr" role="combobox" aria-label={t('market.browserAddress')} aria-invalid={invalid}
      aria-autocomplete="list" aria-expanded={menu.open} aria-controls={menu.open ? listId : undefined}
      aria-activedescendant={menu.index >= 0 ? `${listId}-${menu.index}` : undefined}
      value={address} onChange={event => { change(event.target.value); menu.edit(); }}
      onFocus={() => { input.onFocus(); menu.edit(); }}
      onBlur={({ currentTarget }) => {
        input.onBlur(); blur();
        // WebView2 keeps the input as the owner's active element when focus moves to the popup window.
        if (!overlay || currentTarget.ownerDocument.activeElement !== currentTarget) menu.close();
      }} onKeyDown={menu.onKeyDown}
      onCompositionStart={menu.onCompositionStart} onCompositionEnd={menu.onCompositionEnd}
      placeholder={t('market.browserSearchOrAddress')} spellCheck={false} autoComplete="off" />
    {overlay ? createPortal(suggestions, overlay) : suggestions}
  </>;
}
