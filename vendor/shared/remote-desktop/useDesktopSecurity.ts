import { useEffect, useRef, useState } from 'react';
import { AUTO_UNLOCK_ERRORS, DEFAULT_DESKTOP_SECURITY, type DesktopSecurity, type DesktopSecurityChange } from './security';
import type { DisplayController } from './windowSession';

export function useDesktopSecurity(receiver: { current?: DisplayController }, active: boolean) {
  const [value, setValue] = useState(DEFAULT_DESKTOP_SECURITY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const pending = useRef(false);
  const initialRead = useRef<Promise<void>>();
  const [legacyClipboardSync, setLegacyClipboardSync] = useState(true);
  useEffect(() => { if (!active) setError(''); }, [active]);
  const update = async (change: DesktopSecurityChange) => {
    const current = receiver.current;
    if (!current || pending.current) return false;
    pending.current = true; setSaving(true); setError(''); setSaved(false);
    try {
      await initialRead.current;
      if (receiver.current !== current) return false;
      const state = await current.security(change);
      if (receiver.current !== current) return false;
      setValue(state);
      if (!acknowledged(change, state)) throw new Error('安全选项未能保存，请重试。');
      setSaved(state.clipboardSync !== undefined || change.autoUnlock !== undefined);
      return true;
    } catch (cause) {
      const message = typeof cause === 'string' ? cause : cause instanceof Error ? cause.message : '';
      if (receiver.current === current) setError(AUTO_UNLOCK_ERRORS.find(item => item === message)
        ?? '安全选项未能保存，请重试。');
      return false;
    } finally { pending.current = false; setSaving(false); }
  };
  useEffect(() => {
    if (!active || saving || value.autoUnlock?.status !== 'unlocking') return;
    const current = receiver.current;
    if (!current) return;
    let disposed = false;
    const unavailable = () => {
      if (disposed || pending.current || initialRead.current) return;
      initialRead.current = current.security({}).then(state => {
        if (!disposed && receiver.current === current && !pending.current) setValue(state);
      }).catch(() => {
        if (!disposed && receiver.current === current) setError('自动解锁状态未能更新，请重新连接后查看。');
      }).finally(() => { initialRead.current = undefined; });
    };
    const stop = current.watchSecurity?.(unavailable);
    if (!stop) unavailable();
    return () => { disposed = true; stop?.(); };
  }, [active, saving, value.autoUnlock?.status, receiver, receiver.current?.displayId]);
  const receive = (state?: DesktopSecurity) => {
    setValue(state ?? DEFAULT_DESKTOP_SECURITY);
    if (!state) { setSaved(false); setError(''); setLegacyClipboardSync(true); }
  };
  const clipboardSync = value.clipboardSync ?? legacyClipboardSync;
  return { value, saving, saved, error, update, receive, clipboardSync,
    toggleClipboardSync: () => {
      if (value.clipboardSync === undefined) setLegacyClipboardSync(current => !current);
      else void update({ clipboardSync: !clipboardSync });
    } };
}

function acknowledged(change: DesktopSecurityChange, state: DesktopSecurity) {
  return (change.autoUnlock === undefined || state.autoUnlock?.enabled === change.autoUnlock.enabled)
    && (change.lockOnDisconnect === undefined || state.lockOnDisconnect === change.lockOnDisconnect)
    && (change.muteHost === undefined || state.muteHost === change.muteHost)
    && (change.clipboardSync === undefined || state.clipboardSync === change.clipboardSync);
}
