import { useEffect, useRef, useState } from 'react';
import { uiText } from '../localization/uiText';
import { antigravityError, type AntigravityLogin, type AntigravityTransport } from './antigravityAccounts';
import type { AntigravityManagement } from './useAntigravityAccounts';

export function useAntigravityLogin(transport: AntigravityTransport, accountId: string | undefined, onSaved: () => void) {
  const [login, setLogin] = useState<AntigravityLogin>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const current = useRef<string | undefined>(undefined);
  const pending = useRef(false);
  useEffect(() => () => {
    generation.current++;
    if (current.current) {
      // Cancellation is best effort when the remote computer disconnects or the session has expired.
      void transport.request({ action: 'cancel', loginId: current.current }).catch(() => undefined);
    }
  }, [transport]);

  const start = async () => {
    if (pending.current) return;
    const expected = ++generation.current;
    pending.current = true; setBusy(true); setError(''); setLogin(undefined);
    try {
      if (current.current) await transport.request({ action: 'cancel', loginId: current.current }).catch(() => undefined);
      current.current = undefined;
      const result = await transport.request<AntigravityLogin>({ action: 'start', accountId });
      if (expected !== generation.current) {
        void transport.request({ action: 'cancel', loginId: result.loginId }).catch(() => undefined); return;
      }
      current.current = result.loginId; setLogin(result);
    } catch (error) { if (expected === generation.current) setError(antigravityError(error)); }
    finally { pending.current = false; if (expected === generation.current) setBusy(false); }
  };

  const submit = async (callbackUrl: string) => {
    if (!login || pending.current) return;
    const expected = generation.current;
    pending.current = true; setBusy(true); setError('');
    try {
      await transport.request({ action: 'submit', loginId: login.loginId, callbackUrl });
      if (expected === generation.current) { current.current = undefined; onSaved(); }
    } catch (error) { if (expected === generation.current) setError(antigravityError(error)); }
    finally { pending.current = false; if (expected === generation.current) setBusy(false); }
  };
  return { login, busy, error, start, submit };
}

/** Phone sheets must keep the callback tied to the account on the original computer. */
export function useAntigravityReauthorization(manager: AntigravityManagement, id: string,
  openUrl: (url: string) => Promise<unknown>) {
  const close = () => manager.setDialog(undefined);
  const auth = useAntigravityLogin(manager.transport, id, () => { close(); manager.reload(); });
  const [callback, setCallback] = useState('');
  const [failed, setFailed] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const url = auth.login?.authorizationUrl;
  const open = async () => {
    if (!url) return;
    setFailed(false);
    try {
      if (new URL(url).origin !== 'https://accounts.google.com') { setFailed(true); return; }
      await openUrl(url);
    } catch { setFailed(true); setShowLink(true); }
  };
  const start = () => { setFailed(false); setShowLink(false); setCallback(''); void auth.start(); };
  return {
    url, callback, setCallback, open, showLink, toggleLink: () => setShowLink(value => !value),
    start, close, busy: auth.busy, submit: () => auth.submit(callback),
    error: auth.error || (failed ? uiText('client.officialAccounts.openBrowserFailed') : ''),
  };
}
