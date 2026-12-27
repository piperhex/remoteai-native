import { useEffect, useRef, useState } from 'react';
import type { MessageKey } from '@remoteai/i18n';
import { parseContextCapacity, TOKENS_PER_K, type ContextSettingsApi } from '../contextSettings';

export function useContextSettings(threadId: string, api: ContextSettingsApi) {
  const [value, setValue] = useState('');
  const [loading, setLoading] = useState(true);
  const [hint, setHint] = useState<MessageKey>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<MessageKey>();
  const [attempt, setAttempt] = useState(0);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setHint(undefined); setError(undefined);
    void api.read(threadId).then(settings => {
      if (cancelled) return;
      setValue(settings.capacity === null ? '' : String(settings.capacity / TOKENS_PER_K));
      setHint(settings.appliesNextTurn ? 'client.chatSettings.context.nextTurnHint'
        : 'client.chat.appliesToThisConversationImmediatelyAnActiveReplyWillPause');
    }).catch(() => {
      if (!cancelled) setError('client.errors.couldNotLoadContextSettingsPleaseTryAgain');
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [threadId, api, attempt]);

  const save = async (onNextTurn?: () => void) => {
    if (!hint || loading || pending.current) return false;
    const capacity = parseContextCapacity(value);
    if (capacity === undefined) {
      setError('client.errors.enterAContextCapacityBetween1And100000K');
      return false;
    }
    pending.current = true; setSaving(true); setError(undefined);
    try {
      const result = await api.write(threadId, { capacity });
      if (!mounted.current) return false;
      // An older remote host can still report a failed continuation.
      if (result.update === 'resumeFailed' || result.update === 'paused') {
        setError(result.update === 'paused'
          ? 'client.errors.capacityUpdatedTheConversationIsPausedCloseSettingsAndSelect'
          : 'client.errors.capacityUpdatedButTheReplyCouldNotResumeCloseSettings');
        return false;
      }
      if (result.update === 'nextTurn') onNextTurn?.();
      return true;
    } catch {
      if (mounted.current) setError('client.chatSettings.context.saveFailed');
      return false;
    } finally {
      pending.current = false;
      if (mounted.current) setSaving(false);
    }
  };
  return { value, setValue, loading, loaded: !!hint, hint, saving, error, save, retry: () => setAttempt(n => n + 1) };
}
