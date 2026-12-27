import { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Empty, theme } from 'antd';
import { KeyRound } from 'lucide-react';
import type { Language } from '@remoteai/i18n';
import { marketText, type MarketText } from '../../provider-market/i18n';
import { useBrowserData } from './context';
import { matchingPasswords, type PasswordFill, type PasswordFocus } from './passwordFocus';
import type { SavedLogin } from './vault';
import type { Login } from './model';
import { VaultUnlock } from './PasswordManager';
import { useBrowserOverlay, useBrowserOwner } from '../overlays/BrowserOverlayProvider';
import { usePasswordPopupPlacement } from './usePasswordPopupPlacement';
import { BrowserWebsiteIcon } from '../icons/BrowserWebsiteIcon';
import './passwordSuggestions.less';

export function PasswordSuggestions({ language, tabId, focus, focusFirstEntry, fill, close, manage }: {
  language: Language; tabId: string; focus: PasswordFocus;
  focusFirstEntry: boolean; fill: PasswordFill; close: () => void; manage: () => void;
}) {
  const t = marketText(language), { token } = theme.useToken(), { passwords } = useBrowserData();
  const overlay = useBrowserOverlay();
  const owner = useBrowserOwner();
  const [busy, setBusy] = useState(false), [error, setError] = useState(false);
  const container = usePasswordPopupPlacement(tabId, focus, overlay);
  const entries = matchingPasswords(passwords.entries, focus);
  const choose = async (entry: Login) => {
    if (busy) return;
    setBusy(true); setError(false);
    try { await fill(entry, focus); close(); }
    catch { setError(true); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (!overlay) container.current?.querySelector<HTMLElement>('button, input')?.focus();
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    owner.addEventListener('keydown', escape);
    overlay?.ownerDocument.addEventListener('keydown', escape);
    owner.defaultView?.addEventListener('browser-popup-dismiss', close);
    return () => {
      owner.removeEventListener('keydown', escape); overlay?.ownerDocument.removeEventListener('keydown', escape);
      owner.defaultView?.removeEventListener('browser-popup-dismiss', close);
    };
  }, [close, overlay, container, owner]);
  useLayoutEffect(() => {
    if (overlay && focusFirstEntry) {
      container.current?.querySelector<HTMLElement>('[data-browser-password-entry]')?.focus();
    }
  }, [overlay, focusFirstEntry, container]);
  return createPortal(<div style={{ position: 'fixed', inset: 0, zIndex: 1800,
    pointerEvents: overlay ? 'none' : undefined }} onPointerDown={close}>
    <div ref={container} className="password-suggestions" data-browser-popup role="dialog"
      aria-label={t('market.browserPasswordChoose')}
      onPointerDown={event => event.stopPropagation()} style={{ background: token.colorBgElevated,
        color: token.colorText, borderColor: token.colorBorderSecondary, fontSize: token.fontSize,
        boxShadow: token.boxShadowSecondary }}>
      <div className="password-suggestions-scroll">
        {passwords.unlocked
          ? <AccountList entries={entries} t={t} busy={busy} choose={choose} />
          : <div className="password-suggestions-unlock"><VaultUnlock t={t} /></div>}
        {error && <p role="alert" style={{ color: token.colorError }}>{t('market.browserPasswordFillFailed')}</p>}
      </div>
      <button type="button" className="password-suggestions-manage" disabled={busy}
        style={{ borderColor: token.colorSplit }} onClick={manage}>
        <KeyRound aria-hidden size="1.25em" />{t('market.browserPasswords')}
      </button>
    </div>
  </div>, overlay ?? owner.body);
}

function AccountList({ entries, t, busy, choose }: {
  entries: SavedLogin[]; t: MarketText; busy: boolean; choose: (entry: Login) => Promise<void>;
}) {
  const { token } = theme.useToken();
  return <div className="password-suggestions-list">
    {!entries.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
      description={t('market.browserPasswordEmpty')} />}
    {entries.map(entry => <button type="button" data-browser-password-entry key={entry.id} disabled={busy}
      className="password-suggestions-entry" onClick={() => void choose(entry)}>
      <BrowserWebsiteIcon url={entry.origin} size={token.fontSizeLG} />
      <span className="password-suggestions-label">
        <strong dir="auto">{entry.username || t('market.browserPasswordUsername')}</strong>
        <span className="password-suggestions-mask" aria-hidden style={{ color: token.colorTextTertiary }}>
          ••••••••
        </span>
      </span>
    </button>)}
  </div>;
}
