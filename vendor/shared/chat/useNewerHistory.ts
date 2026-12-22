import { useEffect, useRef } from 'react';

interface Options {
  threadId?: string;
  latestItemId?: string;
  hasMessages?: boolean;
  loading: boolean;
  loadNewer?: () => Promise<void>;
  nearEnd: () => boolean;
  pause: () => void;
}

/** Only reader input starts a forward read. Continue across folded pages while the same edge is visible. */
export function useNewerHistory(options: Options) {
  const { threadId, latestItemId, loading, loadNewer } = options;
  const current = useRef(options);
  current.current = options;
  const pending = useRef<{ threadId?: string } | undefined>(undefined);
  const intent = useRef<{ threadId?: string; end?: string; waiting: boolean } | undefined>(undefined);
  const cancel = () => { intent.current = undefined; };
  const request = () => {
    const next = current.current;
    const busy = pending.current && pending.current.threadId === next.threadId;
    if (!next.loadNewer || busy || !next.nearEnd()) return;
    intent.current = { threadId: next.threadId, end: next.latestItemId, waiting: next.loading };
    if (next.loading) return;
    const read = { threadId: next.threadId };
    pending.current = read;
    next.pause();
    void next.loadNewer().finally(() => {
      if (pending.current === read) pending.current = undefined;
    });
  };
  const enabled = Boolean(loadNewer);
  useEffect(() => {
    if (!enabled || pending.current?.threadId !== threadId) pending.current = undefined;
    const previous = intent.current;
    if (!previous) return;
    if (!enabled || previous.threadId !== threadId) return cancel();
    if (loading || (!previous.waiting && previous.end === latestItemId)) return;
    // On tall screens a replacement page can still fit. Give the reader time to read its messages.
    if (!previous.waiting && current.current.hasMessages) return cancel();
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (intent.current !== previous) return;
        cancel();
        request();
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [threadId, latestItemId, loading, enabled]);
  return { request, cancel };
}
