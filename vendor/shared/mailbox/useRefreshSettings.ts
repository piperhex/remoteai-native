import { useRef, useState, useSyncExternalStore } from 'react';
import { type MailRefreshInterval, validMailRefreshSeconds } from './refreshInterval';

export function useRefreshSettings(interval: MailRefreshInterval, close: () => void) {
  const saved = useSyncExternalStore(interval.subscribe, interval.snapshot);
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const value = draft ?? String(saved);
  const seconds = /^\d+$/.test(value) ? Number(value) : NaN;
  const valid = validMailRefreshSeconds(seconds);
  const save = async () => {
    if (!valid || pending.current) return;
    pending.current = true;
    setSaving(true);
    setFailed(false);
    try { await interval.save(seconds); close(); }
    catch { setFailed(true); }
    finally { pending.current = false; setSaving(false); }
  };
  return { value, setDraft, saving, failed, valid, save, close: () => { if (!pending.current) close(); } };
}
