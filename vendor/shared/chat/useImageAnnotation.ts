import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useImageAnnotationTarget } from './ImageAnnotations';
import type { ConnectionMode } from '../remote-chat/protocol';

interface EditingImage { source: string; scope: string; owner: object; mode?: ConnectionMode }
const unavailable = () => false;
const noSubscription = () => () => {};

export function useImageAnnotation(load: (mode?: ConnectionMode) => Promise<string>, sourceKey?: string | boolean) {
  const target = useImageAnnotationTarget();
  const available = useSyncExternalStore(target?.subscribe ?? noSubscription, target?.available ?? unavailable);
  const [editing, setEditing] = useState<EditingImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(true);
  const generation = useRef(0);
  useLayoutEffect(() => {
    generation.current++;
    setEditing(null); setFailed(false);
  }, [sourceKey]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const open = async () => {
    const receiver = target?.current;
    if (!receiver || pending.current) return;
    const started = generation.current;
    pending.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const source = await load(receiver.mode);
      if (mounted.current && started === generation.current && target.current === receiver) {
        setEditing({ source, scope: receiver.scope, owner: receiver.owner, mode: receiver.mode });
      }
    } catch { if (mounted.current && started === generation.current) setFailed(true); }
    finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const save = (url: string) => {
    const receiver = target?.current;
    if (!receiver || receiver.owner !== editing?.owner || receiver.scope !== editing.scope) {
      throw new Error('Annotation target unavailable');
    }
    receiver.add(url);
    requestAnimationFrame(() => { if (target.current === receiver) receiver.focus(); });
  };
  return { available, editing, busy, failed, open, save, cancel: () => setEditing(null) };
}
