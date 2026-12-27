import { useEffect, useRef, useState } from 'react';
import { Button, theme } from 'antd';
import { ExternalLink, Globe } from 'lucide-react';
import type { BrowserSurfaceProps } from '../../provider-market/ProviderBrowser';
import { pageUrl } from '../../provider-market/pageLink';
import { uiText } from '../../localization/uiText';
import { openExternalUrl } from '../../platform/openExternalUrl';

/** Ordinary tabs have no client-owned capture session. Opening is explicit and never creates an iframe. */
export function HostedBrowserSurface({ tab, onLoadingChange, t }: BrowserSurfaceProps) {
  const { token } = theme.useToken();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const alive = useRef(true);
  const loading = useRef(onLoadingChange); loading.current = onLoadingChange;
  const address = pageUrl(tab.url);
  const supported = address && !address.username && !address.password;
  const headers = Object.keys(tab.headers).length > 0;
  useEffect(() => {
    alive.current = true; loading.current?.(false);
    return () => { alive.current = false; };
  }, []);
  const open = async () => {
    if (pending.current || !supported || headers) return;
    pending.current = true; setBusy(true); setFailed(false);
    try { await openExternalUrl(address.href); }
    catch { if (alive.current) setFailed(true); }
    finally { pending.current = false; if (alive.current) setBusy(false); }
  };
  const hint = headers ? uiText('client.hostedBrowser.headersOnClientHint')
    : uiText('client.hostedBrowser.openOnClientHint');
  return <div className="pm-browser-surface" data-page-capture={tab.url ? "external" : undefined}><section className="pm-browser-feedback" role="status">
    <Globe size={32} aria-hidden />
    <p>{!tab.url ? t('market.browserBlank') : !supported ? t('market.browserInvalidUrl') : hint}</p>
    {supported && !headers && <Button type="primary" icon={<ExternalLink size={16} />} loading={busy}
      style={{ background: token.colorPrimary, color: token.colorTextLightSolid, paddingInline: token.paddingSM }}
      onClick={() => { void open(); }}>{uiText('client.terminal.openOnHostBrowser')}</Button>}
    {failed && <p role="alert">{uiText('client.conversation.couldNotOpenTheLinkPleaseTryAgainShortly')}</p>}
  </section></div>;
}
