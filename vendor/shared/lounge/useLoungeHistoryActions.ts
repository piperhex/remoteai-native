import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LoungeController } from './controller';
import type { LoungeMessage } from './types';
import { historyKey } from './archive';

export function useLoungeHistoryActions(controller: LoungeController, open: boolean) {
  const { conversation, historyDeletionRevision } = useSyncExternalStore(controller.subscribe, controller.snapshot);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Map<string, LoungeMessage>>(new Map());
  const [confirmation, setConfirmation] = useState<'all' | 'selected'>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const context = useRef(0);
  const inFlight = useRef(false);
  useEffect(() => {
    context.current++;
    setSelecting(false); setSelected(new Map()); setConfirmation(undefined); setError(false); setPending(false);
  }, [controller, conversation, open]);
  useEffect(() => {
    setSelected(previous => new Map([...previous].filter(([, message]) => controller.retainsHistory(message))));
  }, [controller, historyDeletionRevision]);
  const toggle = (message: LoungeMessage) => {
    if (pending) return;
    setSelected(previous => {
      const next = new Map(previous), key = historyKey(message);
      if (next.has(key)) next.delete(key); else next.set(key, message);
      return next;
    });
  };
  const cancelSelection = () => { setSelecting(false); setSelected(new Map()); setError(false); };
  const confirm = async () => {
    if (!confirmation || inFlight.current) return;
    const current = context.current;
    inFlight.current = true; setPending(true); setError(false);
    try {
      if (confirmation === 'all') await controller.clearHistory(conversation);
      else await controller.deleteHistory({ conversation, keys: [...selected.keys()] });
      if (current === context.current) { cancelSelection(); setConfirmation(undefined); }
    } catch { if (current === context.current) setError(true); }
    finally { inFlight.current = false; if (current === context.current) setPending(false); }
  };
  return { selecting, selected, confirmation, pending, error, toggle, confirm,
    select: () => { setSelecting(true); setError(false); }, cancelSelection,
    request: (kind: 'all' | 'selected') => { setError(false); setConfirmation(kind); },
    cancelConfirmation: () => { if (!pending) { setConfirmation(undefined); setError(false); } } };
}

export type LoungeHistoryActions = ReturnType<typeof useLoungeHistoryActions>;
