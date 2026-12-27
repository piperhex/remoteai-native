import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Maximize2, Minimize2, RotateCw, X } from 'lucide-react';
import type { BrowserAction, BrowserTab } from '../provider-market/browserState';
import type { MarketText } from '../provider-market/i18n';
import { uiText } from '../localization/uiText';
import { BrowserWebsiteIcon } from './icons/BrowserWebsiteIcon';
import { BrowserAddressField } from './BrowserAddressField';

export function BrowserToolbar({ tab, loading, fullscreen, toggleFullscreen, submitAddress, action, t, actions, star,
  settings, active, overlayChanged, zoomAnchor }: {
  zoomAnchor?: (element: HTMLSpanElement | null) => void;
  loading: boolean; active: boolean; overlayChanged: (open: boolean) => void;
  tab?: BrowserTab; fullscreen: boolean; toggleFullscreen: () => void;
  submitAddress: (value: string) => URL | null; action: (action: BrowserAction) => void; t: MarketText; actions?: ReactNode;
  star?: ReactNode; settings?: ReactNode;
}) {
  const toolbar = useRef<HTMLDivElement>(null);
  const blurAddress = () => toolbar.current?.querySelector('input')?.blur();
  const [address, setAddress] = useState(tab?.url ?? '');
  const [invalid, setInvalid] = useState(false);
  const editingTab = useRef<string>();
  useEffect(() => {
    if (tab && editingTab.current === tab.id) return;
    editingTab.current = undefined;
    setAddress(tab?.url ?? ''); setInvalid(false);
  }, [tab?.id, tab?.url]);
  const submit = (value: string) => {
    const url = submitAddress(value);
    setInvalid(!url);
    if (url) { editingTab.current = undefined; setAddress(url.href); blurAddress(); }
  };
  return <div ref={toolbar} className="pm-browser-toolbar">
    <button aria-label={t('market.browserBack')} title={t('market.browserBack')}
      disabled={!tab?.url} onClick={() => action('back')}><ArrowLeft size={17} /></button>
    <button aria-label={t('market.browserForward')} title={t('market.browserForward')}
      disabled={!tab?.url} onClick={() => action('forward')}><ArrowRight size={17} /></button>
    <button aria-label={t(loading ? 'market.cancel' : 'market.browserReload')}
      title={t(loading ? 'market.cancel' : 'market.browserReload')}
      disabled={!tab?.url} onClick={() => action(loading ? 'stop' : 'reload')}>
      {loading ? <X size={17} /> : <RotateCw size={17} />}</button>
    <form onSubmit={event => { event.preventDefault(); submit(address); }}>
      <BrowserWebsiteIcon url={tab?.incognito ? undefined : tab?.url} size={15} />
      <BrowserAddressField address={address} context={tab?.id ?? ''} active={active}
        invalid={invalid} change={value => { editingTab.current = tab?.id; setAddress(value); setInvalid(false); }}
        blur={() => { editingTab.current = undefined; }}
        submit={submit} overlayChanged={overlayChanged} t={t} />
      {zoomAnchor && <span className="browser-zoom-anchor" ref={zoomAnchor} />}
      {star}<button type="submit" aria-label={t('market.visitPage')}><ArrowRight size={16} /></button>
    </form>
    {actions}
    <button aria-label={t(fullscreen ? 'market.browserRestore' : 'market.browserFullscreen')}
      title={t(fullscreen ? 'market.browserRestore' : 'market.browserFullscreen')} onClick={toggleFullscreen}>
      {fullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button>
    {settings}
    {invalid && <span className="pm-browser-address-error" role="alert">{/^file:/i.test(address.trim())
      ? uiText('client.errorsCodexGui.invalidFilePathChooseTheFileAgain') : t('market.browserInvalidUrl')}</span>}
  </div>;
}
